import {createRxDatabase, RxCollection, RxDatabase, RxReplicationWriteToMasterRow} from 'rxdb';
import {replicateRxCollection} from 'rxdb/plugins/replication';
import {getRxStorageMemory} from 'rxdb/plugins/storage-memory';

import {pushQueryBuilder} from './sync-utils';

/**
 * Local rows sent to the server in one push, in the order rxdb hands them to the push handler.
 */
type PushRow = RxReplicationWriteToMasterRow<any>;

const schema = {
  title: 'items',
  version: 0,
  type: 'object',
  primaryKey: 'id',
  properties: {
    id: {type: 'string', maxLength: 100},
    name: {type: 'string'},
    updated_at: {type: 'string'},
    is_deleted: {type: 'boolean'},
  },
  required: ['id', 'updated_at'],
} as const;

let dbCount = 0;

async function createCollection(): Promise<{db: RxDatabase; items: RxCollection}> {
  const db = await createRxDatabase({
    name: `push-guard-${Date.now()}-${dbCount++}`,
    storage: getRxStorageMemory(),
  });
  const {items} = await db.addCollections({items: {schema}});
  return {db, items};
}

/**
 * Runs one non-live push-only cycle, the way the app does when it comes back online, and
 * returns every batch the push handler received.
 */
async function pushCycle(items: RxCollection): Promise<PushRow[][]> {
  const batches: PushRow[][] = [];
  const state = replicateRxCollection({
    collection: items,
    replicationIdentifier: 'push-guard',
    live: false,
    push: {
      batchSize: 20000,
      handler: async rows => {
        batches.push(rows);
        // As the app's pushResponseModifier: never report a conflict.
        return [];
      },
    },
  });
  await state.awaitInitialReplication();
  await state.cancel();
  return batches;
}

/**
 * Applies a push mutation the way Postgres does: a row that does not exist is inserted, an
 * existing row is updated only where the `on_conflict.where` holds for it.
 * @returns The ids of the rows the server actually wrote.
 */
function applyPush(
  serverUpdatedAt: Map<string, string>,
  query: string,
  docs: {id: string; updated_at: string}[],
): string[] {
  return docs
    .filter(doc => {
      const current = serverUpdatedAt.get(doc.id);
      if (current == null) {
        return true;
      }
      // The guard of this row: its own clause when the query has one per row, otherwise
      // the single `updated_at` bound the whole batch shares.
      const lte =
        new RegExp(`\\{id:\\{_eq:"${doc.id}"\\},updated_at:\\{_lte:"([^"]+)"\\}\\}`).exec(
          query,
        )?.[1] ?? /updated_at:\{_lte:"([^"]+)"\}/.exec(query)?.[1];
      expect(lte).toBeDefined();
      return new Date(current).getTime() <= new Date(lte!).getTime();
    })
    .map(doc => doc.id);
}

describe('push of an offline backlog', () => {
  let db: RxDatabase | undefined;

  afterEach(async () => {
    await db?.remove();
    db = undefined;
  });

  it('reaches the push in the order of the local writes', async () => {
    const created = await createCollection();
    db = created.db;
    const items = created.items;
    await items.bulkInsert(
      ['a', 'b', 'c'].map(id => ({id, name: id, updated_at: '2026-12-01T08:00:00.000Z'})),
    );
    // Online: the three documents reach the server.
    await pushCycle(items);

    // Offline: c, then a, then b are edited, and d is created last.
    for (const [id, at] of [
      ['c', '2026-12-10T09:00:00.000Z'],
      ['a', '2026-12-10T10:00:00.000Z'],
      ['b', '2026-12-10T11:00:00.000Z'],
    ]) {
      const doc = await items.findOne(id).exec();
      await doc!.incrementalPatch({name: `${id}-edited`, updated_at: at});
    }
    await items.insert({id: 'd', name: 'd', updated_at: '2026-12-10T12:00:00.000Z'});

    // Back online: one push for the whole backlog.
    const batches = await pushCycle(items);

    expect(batches.length).toBe(1);
    expect(batches[0].map(row => row.newDocumentState.id)).toEqual(['d', 'c', 'a', 'b']);
  });

  it('writes every edit newer than the server row, whatever its place in the batch', async () => {
    const created = await createCollection();
    db = created.db;
    const items = created.items;
    await items.bulkInsert(
      ['a', 'b', 'c'].map(id => ({id, name: id, updated_at: '2026-12-01T08:00:00.000Z'})),
    );
    await pushCycle(items);

    // Offline: c, then a, then b are edited.
    for (const [id, at] of [
      ['c', '2026-12-10T09:00:00.000Z'],
      ['a', '2026-12-10T10:00:00.000Z'],
      ['b', '2026-12-10T11:00:00.000Z'],
    ]) {
      const doc = await items.findOne(id).exec();
      await doc!.incrementalPatch({name: `${id}-edited`, updated_at: at});
    }
    // Meanwhile someone else changed b on the server at 10:30, before the local edit of b.
    const server = new Map([
      ['a', '2026-12-01T08:00:00.000Z'],
      ['b', '2026-12-10T10:30:00.000Z'],
      ['c', '2026-12-01T08:00:00.000Z'],
    ]);

    const [rows] = await pushCycle(items);
    const {query} = pushQueryBuilder(items)(rows) as {query: string};
    const written = applyPush(
      server,
      query,
      rows.map(row => row.newDocumentState),
    );

    // Every local edit is newer than its server row, so all three must be written. The
    // guard compares each row with the first document of the batch instead: b's edit at
    // 11:00 is checked against c's at 09:00, and the server drops it without a word.
    expect(written.sort()).toEqual(['a', 'b', 'c']);
  });

  it('does not let an old edit overwrite a newer server change behind a new document', async () => {
    const created = await createCollection();
    db = created.db;
    const items = created.items;
    await items.bulkInsert(
      ['a', 'c'].map(id => ({id, name: id, updated_at: '2026-12-01T08:00:00.000Z'})),
    );
    await pushCycle(items);

    // Offline: c and a are edited, then d is created.
    for (const [id, at] of [
      ['c', '2026-12-10T09:00:00.000Z'],
      ['a', '2026-12-10T10:00:00.000Z'],
    ]) {
      const doc = await items.findOne(id).exec();
      await doc!.incrementalPatch({name: `${id}-edited`, updated_at: at});
    }
    await items.insert({id: 'd', name: 'd', updated_at: '2026-12-10T12:00:00.000Z'});
    // Meanwhile someone else changed c on the server at 09:30, after the local edit of c.
    const server = new Map([
      ['a', '2026-12-01T08:00:00.000Z'],
      ['c', '2026-12-10T09:30:00.000Z'],
    ]);

    const [rows] = await pushCycle(items);
    const {query} = pushQueryBuilder(items)(rows) as {query: string};
    const written = applyPush(
      server,
      query,
      rows.map(row => row.newDocumentState),
    );

    // d goes first in the batch: the guard used to compare every row with d's 12:00, so
    // the 09:00 edit of c overwrote the server change made at 09:30.
    expect(written.sort()).toEqual(['a', 'd']);
  });
});

describe('push after a reload during a pull', () => {
  let db: RxDatabase | undefined;

  afterEach(async () => {
    await db?.remove();
    db = undefined;
  });

  it('sends back nothing the server already has, and only once', async () => {
    const created = await createCollection();
    db = created.db;
    const items = created.items;
    // A page written to the local database, the reload coming before its server versions:
    // the documents are there and rxdb knows nothing of them, as for local changes.
    const page = ['a', 'b', 'c'].map(id => ({
      id,
      name: id,
      updated_at: '2026-12-18T10:38:56.068365+00:00',
      // c was deleted on the server: it comes with the flag, and is still a server version.
      is_deleted: id === 'c',
    }));
    await items.bulkInsert(page);
    // b was deleted by a client: the server keeps it with both flags.
    await (await items.findOne('b').exec())!.remove();
    // Before the reload the user had also created a document, and deleted a pulled one, which
    // stamps it like any other local write.
    await items.insert({id: 'd', name: 'd', updated_at: '2026-12-18T10:39:00.000Z'});
    await items.insert({id: 'e', name: 'e', updated_at: '2026-12-18T10:38:56.068365+00:00'});
    const e = await items.findOne('e').exec();
    await (await e!.incrementalPatch({updated_at: '2026-12-18T10:39:30.000Z'})).remove();

    const [rows] = await pushCycle(items);
    const {variables} = pushQueryBuilder(items)(rows) as {variables: {docs: {id: string}[]}};

    expect(rows.length).toBe(5);
    expect(variables.docs.map(doc => doc.id).sort()).toEqual(['d', 'e']);
    // rxdb has taken the left-out documents as pushed: the next cycle has nothing to send.
    expect(await pushCycle(items)).toEqual([]);
  });
});
