import {RxCollection, RxDocumentData, RxJsonSchema, RxReplicationWriteToMasterRow} from 'rxdb';

import {DataServiceSyncOptions, Model} from './public_api';
import {PullQueryContextChecks} from './data-create-collection-request';
import {PullGrantsDiff} from './pull-grants';
import {
  generateBackfillWhere,
  generateSyncPullChecks,
  isPulledEcho,
  isPullOverlapClosed,
  PULL_CHECKPOINT_OVERLAP_MS,
  PUSH_GUARD_CHUNK_SIZE,
  PullCheckpoint,
  pullQueryBuilder,
  pullResponseModifier,
  pushQueryBuilder,
  startingPullCheckpoint,
  subscriptionQueryBuilder,
  syncOrderedCollections,
} from './sync-utils';

const schemas = [
  {
    title: 'model1',
    version: 0,
    type: 'object',
    properties: {
      id: {type: 'string', primary: true, maxLength: 200},
      model3Id: {type: 'string', ref: 'model3'},
      updated_at: {type: 'string'},
    },
  },
  {
    title: 'model2',
    version: 0,
    type: 'object',
    properties: {
      id: {type: 'string', primary: true, maxLength: 200},
      model1Id: {type: 'string', ref: 'model1'},
      foo: {type: 'object', bar: {type: 'string'}, model3Id: {type: 'string', ref: 'model3'}},
      updated_at: {type: 'string'},
    },
  },
  {
    title: 'model3',
    version: 0,
    type: 'object',
    primaryKey: 'id',
    properties: {
      id: {type: 'string'},
      updated_at: {type: 'string', maxLength: 200},
    },
  },
] as RxJsonSchema<any>[];

const collections = schemas.map(
  schema => ({name: schema.title, schema: {jsonSchema: schema}} as RxCollection),
);

const syncOptions: DataServiceSyncOptions = {
  collection: collections[0],
  replicationIdentifier: 'test-replication',
  url: {http: 'host'},
  batchSizePull: 10,
  batchSizePush: 10,
};

type pullQueryMock = (doc: RxDocumentData<any> | null) => {query: string; variables: any};
type pushQueryMock = (docs: RxReplicationWriteToMasterRow<RxDocumentData<any>>[]) => {
  query: string;
  variables: any;
};

async function getQueryString(query: {query: string} | Promise<{query: string}>): Promise<string> {
  if (query instanceof Promise) {
    return (await query).query;
  }
  return query.query;
}

describe('syncOrderedCollections', () => {
  it('should sort collections for sync purposes', () => {
    const sorted = syncOrderedCollections(collections);
    expect(sorted.length).toBe(collections.length);
    expect(sorted[0].schema.jsonSchema.title).toBe('model3');
    expect(sorted[1].schema.jsonSchema.title).toBe('model1');
    expect(sorted[2].schema.jsonSchema.title).toBe('model2');
  });
});

describe('pullQueryBuilder', () => {
  it('should create a pull sync query for a given collection', async () => {
    const collection = collections[0];
    const newDate = new Date();
    const timestampDoc = newDate.toUTCString();
    const timestamp = new Date(
      new Date(timestampDoc).getTime() - PULL_CHECKPOINT_OVERLAP_MS,
    ).toUTCString();
    let pullQuery =
      `{ model1( ` +
      `where: {updated_at:{_gte:"${timestamp}"}}, ` +
      `order_by: [{updated_at: asc}, {id: asc}] ` +
      `) { id model3Id updated_at } }`;
    const doc: RxDocumentData<Model> = {
      id: 'foo',
      created_at: timestampDoc,
      updated_at: timestampDoc,
    } as RxDocumentData<Model>;

    let queryBuilder = pullQueryBuilder(collection, syncOptions) as pullQueryMock;
    let query = queryBuilder(doc);
    let queryStr = (await getQueryString(query)).replace(/[\s]+/g, ' ');
    expect(queryStr).toEqual(pullQuery);

    pullQuery =
      `{ model1( ` +
      `where: {foo:"bar",updated_at:{_gte:"${timestamp}"}}, ` +
      `order_by: [{updated_at: asc}, {id: asc}] ` +
      `) { id } }`;
    queryBuilder = pullQueryBuilder(collection, syncOptions, {
      where: {foo: 'bar'},
      fields: ['id'],
    }) as pullQueryMock;
    query = queryBuilder(doc);
    queryStr = (await getQueryString(query)).replace(/[\s]+/g, ' ');
    expect(queryStr).toEqual(pullQuery);
  });
});

describe('pullQueryBuilder checkpoint overlap', () => {
  const collection = collections[0];

  it('reaches back the overlap before the checkpoint', async () => {
    const queryBuilder = pullQueryBuilder(collection, syncOptions, {
      fields: ['id'],
    }) as pullQueryMock;
    const checkpoint = {id: 'b', updated_at: '2026-12-10T10:00:03.250000+00:00'};

    const queryStr = await getQueryString(queryBuilder(checkpoint as any));

    expect(queryStr).toContain(`updated_at:{_gte:"Thu, 10 Dec 2026 09:55:03 GMT"}`);
  });

  it('never asks for a time before the epoch', async () => {
    const queryBuilder = pullQueryBuilder(collection, syncOptions, {
      fields: ['id'],
    }) as pullQueryMock;
    const checkpoint = {id: 'a', updated_at: new Date(1000).toISOString()};

    const queryStr = await getQueryString(queryBuilder(checkpoint as any));

    expect(queryStr).toContain(`updated_at:{_gte:"${new Date(0).toUTCString()}"}`);
  });

  /**
   * A server that stamps `updated_at` when the transaction starts and makes the row visible
   * only when it commits, answering the queries the builder writes.
   */
  function slowWriteServer(rows: {id: string; stampedAt: string; committedAt: string}[]) {
    return (query: string, now: string): any[] => {
      const since = /updated_at:\{_gte:"([^"]+)"\}/.exec(query)![1];
      return rows
        .filter(r => r.committedAt <= now)
        .filter(r => new Date(r.stampedAt).getTime() >= new Date(since).getTime())
        .map(r => ({id: r.id, updated_at: r.stampedAt}))
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
    };
  }

  it('pulls a slow write that committed after a newer one was pulled', async () => {
    // A is stamped at 10:00:00 but its transaction commits at 10:00:08; B, written
    // meanwhile by someone else, is stamped and committed at 10:00:03. The client pulls
    // at 10:00:04, sees only B, and moves its checkpoint past A's stamp.
    const server = slowWriteServer([
      {id: 'A', stampedAt: '2026-12-10T10:00:00.000Z', committedAt: '2026-12-10T10:00:08.000Z'},
      {id: 'B', stampedAt: '2026-12-10T10:00:03.000Z', committedAt: '2026-12-10T10:00:03.000Z'},
    ]);
    const queryBuilder = pullQueryBuilder(collection, syncOptions, {
      fields: ['id'],
    }) as pullQueryMock;
    const received: string[] = [];
    let checkpoint: PullCheckpoint | null = null;
    for (const now of ['2026-12-10T10:00:04.000Z', '2026-12-10T10:00:09.000Z']) {
      const query = await getQueryString(queryBuilder(checkpoint as any));
      const res: {documents: any[]; checkpoint: PullCheckpoint} = pullResponseModifier(
        server(query, now),
        checkpoint,
        syncOptions.batchSizePull,
      );
      received.push(...res.documents.map(d => d.id));
      checkpoint = res.checkpoint;
    }

    expect(received).toContain('A');
    // A is older than the checkpoint it arrived behind: the checkpoint stays on B.
    expect(checkpoint).toEqual({id: 'B', updated_at: '2026-12-10T10:00:03.000Z'});
  });
});

describe('pull overlap window', () => {
  const collection = collections[0];
  const T = '2026-12-10T10:00:00.250123+00:00';
  const at = (ms: number) => new Date(new Date(T).getTime() + ms).toISOString();
  const minutes = (n: number) => n * 60 * 1000;

  describe('isPullOverlapClosed', () => {
    it('stays open without a pull time', () => {
      expect(isPullOverlapClosed({id: 'a', updated_at: T})).toBe(false);
    });

    it('stays open until a pull is the overlap past the checkpoint', () => {
      const pulledAt = at(PULL_CHECKPOINT_OVERLAP_MS - 1000);
      expect(isPullOverlapClosed({id: 'a', updated_at: T, pulledAt})).toBe(false);
    });

    it('closes once a pull is the overlap past the checkpoint', () => {
      const pulledAt = at(PULL_CHECKPOINT_OVERLAP_MS);
      expect(isPullOverlapClosed({id: 'a', updated_at: T, pulledAt})).toBe(true);
    });

    it('stays open for the starting checkpoint, which has no document', () => {
      const checkpoint = {...startingPullCheckpoint(), pulledAt: new Date().toISOString()};
      expect(isPullOverlapClosed(checkpoint)).toBe(false);
    });

    it('stays open with a pull time it cannot read', () => {
      expect(isPullOverlapClosed({id: 'a', updated_at: T, pulledAt: 'garbage'})).toBe(false);
    });
  });

  describe('the query', () => {
    it('resumes after the checkpoint document, on its exact stamp, once closed', async () => {
      const queryBuilder = pullQueryBuilder(collection, syncOptions, {
        fields: ['id'],
        where: {_and: [{model3Id: {_eq: 'x'}}]},
      }) as pullQueryMock;
      const checkpoint = {id: 'b', updated_at: T, pulledAt: at(minutes(6))};

      const queryStr = await getQueryString(queryBuilder(checkpoint as any));

      expect(queryStr).toContain(
        `where: {_and:[{model3Id:{_eq:"x"}},{_or:[` +
          `{updated_at:{_gt:"${T}"}},` +
          `{updated_at:{_eq:"${T}"},id:{_gt:"b"}}]}]}`,
      );
      expect(queryStr).toContain('order_by: [{updated_at: asc}, {id: asc}]');
    });

    it('reaches back the overlap while open', async () => {
      const queryBuilder = pullQueryBuilder(collection, syncOptions, {
        fields: ['id'],
      }) as pullQueryMock;
      const checkpoint = {id: 'b', updated_at: T, pulledAt: at(minutes(4))};

      const queryStr = await getQueryString(queryBuilder(checkpoint as any));

      expect(queryStr).toContain(`updated_at:{_gte:"Thu, 10 Dec 2026 09:55:00 GMT"}`);
      expect(queryStr).not.toContain('_gt:');
    });

    it('keeps the keyset inside the backfill alternative', async () => {
      const queryBuilder = pullQueryBuilder(collection, syncOptions, {
        fields: ['id'],
        backfillWhere: {id: {_in: ['g']}},
      }) as pullQueryMock;
      const checkpoint = {id: 'b', updated_at: T, pulledAt: at(minutes(6))};

      const queryStr = await getQueryString(queryBuilder(checkpoint as any));

      expect(queryStr).toContain(
        `{_or:[{_or:[{updated_at:{_gt:"${T}"}},{updated_at:{_eq:"${T}"},id:{_gt:"b"}}]},` +
          `{id:{_in:["g"]}}]}`,
      );
    });
  });

  describe('the pull time in the checkpoint', () => {
    const doc = (id: string, updated_at: string) => ({id, updated_at} as any);

    it('is recorded on a checkpoint that moves', () => {
      const res = pullResponseModifier(
        [doc('c', at(1000))],
        {id: 'b', updated_at: T},
        10,
        at(2000),
      );
      expect(res.checkpoint).toEqual({id: 'c', updated_at: at(1000), pulledAt: at(2000)});
    });

    it('is recorded on a checkpoint that stays', () => {
      const res = pullResponseModifier([], {id: 'b', updated_at: T}, 10, at(minutes(6)));
      expect(res.checkpoint).toEqual({id: 'b', updated_at: T, pulledAt: at(minutes(6))});
    });

    it('never goes back', () => {
      const requested = {id: 'b', updated_at: T, pulledAt: at(minutes(6))};
      const res = pullResponseModifier([], requested, 10, at(minutes(1)));
      expect(res.checkpoint).toEqual(requested);
    });

    it('is kept when this pull has no time', () => {
      const requested = {id: 'b', updated_at: T, pulledAt: at(minutes(6))};
      expect(pullResponseModifier([], requested, 10).checkpoint).toEqual(requested);
    });

    it('is not recorded by a full page that dropped the overlap', () => {
      const requested = {id: 'b', updated_at: T};
      const page = [doc('a', at(-1000)), doc('c', at(1000))];
      const res = pullResponseModifier(page, requested, 2, at(minutes(6)));
      expect(res.documents.map(d => d.id)).toEqual(['c']);
      expect(res.checkpoint).toEqual({id: 'c', updated_at: at(1000)});
    });

    it('is not moved forward on a kept checkpoint by a full page that dropped the overlap', () => {
      const requested = {id: 'b', updated_at: T, pulledAt: at(minutes(1))};
      const page = [doc('a', at(-2000)), doc('z', at(-1000))];
      const res = pullResponseModifier(page, requested, 2, at(minutes(6)));
      expect(res.checkpoint).toEqual(requested);
    });
  });

  /**
   * A server that stamps `updated_at` when the transaction starts, with microseconds, and
   * makes the row visible only when it commits, answering the queries the builder writes
   * in both of their forms.
   */
  function server(rows: {id: string; stampedAt: string; committedAt: string}[]) {
    return (query: string, now: string): any[] => {
      const visible = rows.filter(r => r.committedAt <= now);
      const keyset =
        /\{updated_at:\{_gt:"([^"]+)"\}\},\{updated_at:\{_eq:"([^"]+)"\},id:\{_gt:"([^"]+)"\}\}/.exec(
          query,
        );
      let matching;
      if (keyset != null) {
        const [, gt, eq, id] = keyset;
        matching = visible.filter(r => r.stampedAt > gt || (r.stampedAt === eq && r.id > id));
      } else {
        const since = new Date(/updated_at:\{_gte:"([^"]+)"\}/.exec(query)![1]).getTime();
        matching = visible.filter(r => new Date(r.stampedAt).getTime() >= since);
      }
      return matching
        .map(r => ({id: r.id, updated_at: r.stampedAt}))
        .sort((a, b) =>
          a.updated_at === b.updated_at
            ? a.id.localeCompare(b.id)
            : a.updated_at.localeCompare(b.updated_at),
        );
    };
  }

  /**
   * Pulls at each of the given server times, as the replication does, and returns what each
   * pull handed to rxdb and the checkpoint left at the end.
   */
  async function pullAt(answer: (query: string, now: string) => any[], times: string[]) {
    const queryBuilder = pullQueryBuilder(collection, syncOptions, {
      fields: ['id'],
    }) as pullQueryMock;
    const received: string[][] = [];
    let checkpoint: PullCheckpoint | null = null;
    for (const now of times) {
      const query = await getQueryString(queryBuilder(checkpoint as any));
      const res: {documents: any[]; checkpoint: PullCheckpoint} = pullResponseModifier(
        answer(query, now),
        checkpoint,
        20000,
        now,
      );
      received.push(res.documents.map(d => d.id));
      checkpoint = res.checkpoint;
    }
    return {received, checkpoint};
  }

  // The stamp of a row, written as Postgres writes it.
  const stamp = (ms: number) => at(ms).replace(/\.(\d{3})Z$/, '.$1123+00:00');

  it('stops pulling an import again once the overlap has passed', async () => {
    // One push, one transaction: every row of the import shares its stamp.
    const rows = Array.from({length: 30}, (_, i) => ({
      id: `row-${String(i).padStart(2, '0')}`,
      stampedAt: stamp(0),
      committedAt: at(2000),
    }));
    const times = [1, 2, 6, 7, 8].map(n => at(minutes(n)));

    const {received} = await pullAt(server(rows), times);

    // Pulled by every pull within the overlap and by the one that closes it, then no more.
    expect(received.map(r => r.length)).toEqual([30, 30, 30, 0, 0]);
  });

  it('still delivers a slow write that commits before the overlap closes', async () => {
    // A is stamped first and commits four minutes later; B commits at once and is pulled
    // first, moving the checkpoint past A.
    const rows = [
      {id: 'A', stampedAt: stamp(0), committedAt: at(minutes(4))},
      {id: 'B', stampedAt: stamp(1000), committedAt: at(1000)},
    ];
    const times = [2000, minutes(3), minutes(5) + 2000, minutes(7), minutes(8)].map(ms => at(ms));

    const {received} = await pullAt(server(rows), times);

    expect(received.flat()).toContain('A');
    expect(received[3]).toEqual([]);
    expect(received[4]).toEqual([]);
  });

  it('delivers a row of the checkpoint stamp with a lower id that commits later', async () => {
    const rows = [
      {id: 'a', stampedAt: stamp(0), committedAt: at(1000)},
      {id: 'c', stampedAt: stamp(0), committedAt: at(1000)},
      {id: 'b', stampedAt: stamp(0), committedAt: at(minutes(3))},
    ];
    const times = [minutes(1), minutes(4), minutes(6), minutes(7)].map(ms => at(ms));

    const {received, checkpoint} = await pullAt(server(rows), times);

    expect(received.flat()).toContain('b');
    expect(received[3]).toEqual([]);
    expect(checkpoint).toEqual(onDocument({id: 'c', updated_at: stamp(0)}));
  });

  it('delivers the writes after a closed overlap, whatever their id', async () => {
    const rows = [
      {id: 'm', stampedAt: stamp(0), committedAt: at(1000)},
      {id: 'a', stampedAt: stamp(minutes(10)), committedAt: at(minutes(10))},
      {id: 'z', stampedAt: stamp(0), committedAt: at(1000)},
    ];
    const times = [minutes(1), minutes(6), minutes(11)].map(ms => at(ms));

    const {received, checkpoint} = await pullAt(server(rows), times);

    expect(received[1]).toEqual(['m', 'z']);
    expect(received[2]).toEqual(['a']);
    expect(checkpoint).toEqual(onDocument({id: 'a', updated_at: stamp(minutes(10))}));
  });
});

/** Matches a checkpoint on its document, whatever its pull time. */
function onDocument(checkpoint: {id: string; updated_at: string}) {
  return expect.objectContaining(checkpoint);
}

describe('pullQueryBuilder with a backfill', () => {
  const collection = collections[0];
  const doc = {id: 'foo', created_at: 'x', updated_at: 'x'} as RxDocumentData<Model>;

  it('puts the checkpoint in _or with the backfill, inside the current checks', async () => {
    const queryBuilder = pullQueryBuilder(collection, syncOptions, {
      where: {_and: [{form_schema_ref_id: {_in: ['s1', 's9']}}]},
      backfillWhere: {_or: [{form_schema_ref_id: {_in: ['s9']}}]},
      fields: ['id'],
    }) as pullQueryMock;
    const timestamp = new Date(doc.updated_at).toUTCString();

    const queryStr = (await getQueryString(queryBuilder(doc))).replace(/[\s]+/g, ' ');

    // The backfill sits inside the _and of the current checks, so it can only
    // reach documents the permissions already allow: it widens what the
    // checkpoint hides, never what the permissions hide.
    expect(queryStr).toContain(
      `where: {_and:[{form_schema_ref_id:{_in:["s1","s9"]}},` +
        `{_or:[{updated_at:{_gte:"${timestamp}"}},{_or:[{form_schema_ref_id:{_in:["s9"]}}]}]}]}`,
    );
  });

  it('leaves the query exactly as it was when there is no backfill', async () => {
    const queryBuilder = pullQueryBuilder(collection, syncOptions, {
      where: {_and: [{form_schema_ref_id: {_in: ['s1']}}]},
      fields: ['id'],
    }) as pullQueryMock;
    const timestamp = new Date(doc.updated_at).toUTCString();

    const queryStr = (await getQueryString(queryBuilder(doc))).replace(/[\s]+/g, ' ');

    expect(queryStr).toContain(
      `where: {_and:[{form_schema_ref_id:{_in:["s1"]}}],updated_at:{_gte:"${timestamp}"}}`,
    );
  });
});

describe('generateBackfillWhere', () => {
  const diff = (over: Partial<PullGrantsDiff> = {}): PullGrantsDiff => ({
    formSchemas: [],
    reportSchemas: [],
    metrics: {},
    ...over,
  });

  // What `form_data` and `report_data` declare: a schema dimension carried by a
  // reference field, and every metric type at once.
  const dataChecks: PullQueryContextChecks = [
    {checkName: 'user_form_schemas', checkKey: 'form_schema_ref_id'},
    {checkName: 'user_metrics'},
  ];
  // What a metric collection declares: its own type, matched on the document id.
  const projectChecks: PullQueryContextChecks = [{checkName: 'user_metrics', checkKey: 'project'}];
  // What `form_schema` declares: no key, so the schema ids are the document ids.
  const schemaChecks: PullQueryContextChecks = [{checkName: 'user_form_schemas'}];

  it('asks a metric collection for the newly granted ids, by id', () => {
    const where = generateBackfillWhere(diff({metrics: {project: ['p3', 'p4']}}), projectChecks);

    expect(where).toEqual({_or: [{id: {_in: ['p3', 'p4']}}]});
  });

  it('asks a schema collection for the newly granted ids, by id', () => {
    const where = generateBackfillWhere(diff({formSchemas: ['s9']}), schemaChecks);

    expect(where).toEqual({_or: [{id: {_in: ['s9']}}]});
  });

  it('joins the metric types of form data with _or, not _and', () => {
    // The whole point of this function. The current filter joins the dimensions
    // with _and - a form data must pass the schema check *and* every metric type -
    // which is right for "what may I see" and wrong for "what has just been opened
    // to me". An _and over the diff would ask for the documents sitting in a new
    // project *and* in a new area at once: almost always none of them.
    const where = generateBackfillWhere(
      diff({metrics: {project: ['p3'], area: ['a7']}}),
      dataChecks,
    );

    expect(where).toEqual({
      _or: [{project_ref_id: {_in: ['p3']}}, {area_ref_id: {_in: ['a7']}}],
    });
  });

  it('produces an _and over the same diff when the current filter is built instead', () => {
    // The contrast that makes the previous test meaningful, on the code that
    // builds the live filter.
    const asFilter = generateSyncPullChecks(
      {user_metrics: {project: ['p3'], area: ['a7']}} as any,
      dataChecks,
    );

    expect(asFilter._and.length).toBe(2);
    expect(asFilter._and[0]).toEqual({
      _or: [{project_ref_id: {_in: ['p3']}}, {project_ref_id: {_is_null: true}}],
    });
  });

  it('carries the schema dimension alongside the metrics for form data', () => {
    // Granting only a schema, with no metric change, must still bring its form
    // data back: an _or built from the metrics alone would be empty.
    const where = generateBackfillWhere(diff({formSchemas: ['s9']}), dataChecks);

    expect(where).toEqual({_or: [{form_schema_ref_id: {_in: ['s9']}}]});
  });

  it('joins schema and metric dimensions with _or when both widened', () => {
    const where = generateBackfillWhere(
      diff({formSchemas: ['s9'], metrics: {project: ['p3']}}),
      dataChecks,
    );

    expect(where).toEqual({
      _or: [{form_schema_ref_id: {_in: ['s9']}}, {project_ref_id: {_in: ['p3']}}],
    });
  });

  it('never adds an _is_null branch', () => {
    // A document with no metric reference was visible already, so it is not
    // something newly granted and asking for it again is waste.
    const where = generateBackfillWhere(diff({metrics: {project: ['p3']}}), dataChecks);

    expect(JSON.stringify(where)).not.toContain('_is_null');
  });

  it('gives a collection nothing when no dimension it filters by has widened', () => {
    // A report schema grant must not make the project collection ask for anything.
    expect(generateBackfillWhere(diff({reportSchemas: ['r2']}), projectChecks)).toBeNull();
    expect(generateBackfillWhere(diff(), dataChecks)).toBeNull();
  });
});

describe('pushQueryBuilder', () => {
  it('should create a push sync query for a given collection', async () => {
    const collection = collections[0];
    const timestamp = new Date().toISOString();
    const docs: RxReplicationWriteToMasterRow<RxDocumentData<Model>>[] = [
      {
        assumedMasterState: {},
        newDocumentState: {id: 'foo', created_at: timestamp, updated_at: timestamp},
      } as RxReplicationWriteToMasterRow<RxDocumentData<Model>>,
    ];
    const dummyModifier = {modifier: (d: any) => d};
    const modifierSpy = vi.spyOn(dummyModifier, 'modifier');
    const pushQuery =
      ` mutation InsertModel1($docs: [model1_insert_input!]!) { ` +
      `insert_model1( objects: $docs, on_conflict: ` +
      `{ constraint: model1_pkey, update_columns: [model3Id, updated_at], ` +
      `where: {_or:[{id:{_eq:"foo"},updated_at:{_lte:"${timestamp}"}}]} }) { affected_rows returning {id} } } `;
    const queryBuilder = pushQueryBuilder(collection, {
      docModifier: dummyModifier.modifier,
    }) as pushQueryMock;
    const query = queryBuilder(docs);
    const queryStr = (await getQueryString(query)).replace(/[\s]+/g, ' ');
    expect(queryStr).toEqual(pushQuery);
    expect(modifierSpy).toHaveBeenCalledWith(docs[0].newDocumentState);
  });

  const rows = (count: number) =>
    Array.from(
      {length: count},
      (_, i) =>
        ({
          newDocumentState: {
            id: `d${i}`,
            updated_at: `2026-12-10T10:00:${`${i % 60}`.padStart(2, '0')}Z`,
          },
        } as RxReplicationWriteToMasterRow<RxDocumentData<Model>>),
    );

  it('guards every row with its own updated_at', async () => {
    const queryBuilder = pushQueryBuilder(collections[0]) as pushQueryMock;
    const batch = rows(3);

    const queryStr = (await getQueryString(queryBuilder(batch))).replace(/[\s]+/g, ' ');

    expect(queryStr).toContain(
      `where: {_or:[` +
        `{id:{_eq:"d0"},updated_at:{_lte:"2026-12-10T10:00:00Z"}},` +
        `{id:{_eq:"d1"},updated_at:{_lte:"2026-12-10T10:00:01Z"}},` +
        `{id:{_eq:"d2"},updated_at:{_lte:"2026-12-10T10:00:02Z"}}]}`,
    );
  });

  it('splits a large batch into fields of one mutation, each with its own rows', async () => {
    const queryBuilder = pushQueryBuilder(collections[0]) as pushQueryMock;
    const batch = rows(PUSH_GUARD_CHUNK_SIZE * 2 + 1);

    const {query, variables} = queryBuilder(batch);
    const queryStr = query.replace(/[\s]+/g, ' ');

    expect(queryStr).toContain(
      `mutation InsertModel1($docs: [model1_insert_input!]!, ` +
        `$docs_1: [model1_insert_input!]!, $docs_2: [model1_insert_input!]!)`,
    );
    // The first field keeps its name: rxdb reads the response from the first one.
    expect(queryStr).toContain(`{ insert_model1( objects: $docs,`);
    expect(queryStr).toContain(`insert_model1_1: insert_model1( objects: $docs_1,`);
    expect(queryStr).toContain(`insert_model1_2: insert_model1( objects: $docs_2,`);
    expect(variables.docs.length).toBe(PUSH_GUARD_CHUNK_SIZE);
    expect(variables.docs_1.length).toBe(PUSH_GUARD_CHUNK_SIZE);
    expect(variables.docs_2.map((d: Model) => d.id)).toEqual([`d${PUSH_GUARD_CHUNK_SIZE * 2}`]);
    // Each field guards exactly the rows it carries.
    const lastField = queryStr.slice(queryStr.indexOf('insert_model1_2:'));
    expect(lastField).toContain(`{id:{_eq:"d${PUSH_GUARD_CHUNK_SIZE * 2}"}`);
    expect(lastField).not.toContain(`{id:{_eq:"d0"}`);
  });

  it('keeps a where of the caller alongside the row guards', async () => {
    const queryBuilder = pushQueryBuilder(collections[0], {
      where: {_or: [{foo: {_eq: 'bar'}}]},
    }) as pushQueryMock;

    const queryStr = (await getQueryString(queryBuilder(rows(1)))).replace(/[\s]+/g, ' ');

    expect(queryStr).toContain(
      `where: {_and:[{_or:[{foo:{_eq:"bar"}}]},` +
        `{_or:[{id:{_eq:"d0"},updated_at:{_lte:"2026-12-10T10:00:00Z"}}]}]}`,
    );
  });
});

describe('pulled documents going back unchanged', () => {
  const SERVER_STAMP = '2026-12-18T10:38:56.068365+00:00';
  const LOCAL_STAMP = '2026-12-18T10:40:00.000Z';
  const row = (doc: object, assumedMasterState?: object) =>
    ({
      assumedMasterState,
      newDocumentState: {id: 'a', ...doc},
    } as RxReplicationWriteToMasterRow<RxDocumentData<Model>>);

  it('recognises a document with a server stamp and no server version', () => {
    expect(isPulledEcho(row({updated_at: SERVER_STAMP}))).toBe(true);
    expect(isPulledEcho(row({updated_at: '2026-12-18T10:38:56+01:00'}))).toBe(true);
  });

  it('leaves alone a document rxdb knows the server version of', () => {
    expect(isPulledEcho(row({updated_at: SERVER_STAMP}, {id: 'a'}))).toBe(false);
  });

  it('leaves alone a document written here', () => {
    expect(isPulledEcho(row({updated_at: LOCAL_STAMP}))).toBe(false);
  });

  it('leaves alone a deletion made here, which is stamped like any other write', () => {
    expect(isPulledEcho(row({updated_at: LOCAL_STAMP, _deleted: true, is_deleted: true}))).toBe(
      false,
    );
  });

  it('recognises a row deleted on the server, whatever its flags', () => {
    expect(isPulledEcho(row({updated_at: SERVER_STAMP, _deleted: true, is_deleted: true}))).toBe(
      true,
    );
    expect(isPulledEcho(row({updated_at: SERVER_STAMP, _deleted: false, is_deleted: true}))).toBe(
      true,
    );
  });

  it('leaves alone a document with no usable stamp', () => {
    expect(isPulledEcho(row({updated_at: ''}))).toBe(false);
    expect(isPulledEcho(row({updated_at: null}))).toBe(false);
    expect(isPulledEcho(row({}))).toBe(false);
  });

  it('pushes only the documents written here', () => {
    const queryBuilder = pushQueryBuilder(collections[0]) as pushQueryMock;
    const {query, variables} = queryBuilder([
      row({id: 'echo', updated_at: SERVER_STAMP}),
      row({id: 'edit', updated_at: LOCAL_STAMP}),
      row({id: 'deleted', updated_at: LOCAL_STAMP, _deleted: true}),
    ]);

    expect(variables.docs.map((d: Model) => d.id)).toEqual(['edit', 'deleted']);
    expect(query).not.toContain('"echo"');
  });

  it('builds no query when every document is an echo', () => {
    const queryBuilder = pushQueryBuilder(collections[0]) as pushQueryMock;

    expect(queryBuilder([row({id: 'a', updated_at: SERVER_STAMP})])).toEqual({
      query: '',
      variables: {},
    });
  });
});

describe('pullResponseModifier', () => {
  const doc = (id: string, updated_at: string) => ({id, updated_at} as any);

  it('should build the checkpoint from the last pulled document', () => {
    const docs = [doc('a', '2026-07-01T10:00:00+00:00'), doc('b', '2026-07-02T10:00:00+00:00')];
    const res = pullResponseModifier(docs);
    expect(res.documents).toEqual(docs);
    expect(res.checkpoint).toEqual({id: 'b', updated_at: '2026-07-02T10:00:00+00:00'});
  });

  it('should keep the requested checkpoint when nothing new was pulled', () => {
    // Rewinding here would make the next pull re-download the whole collection.
    const requested = {id: 'b', updated_at: '2026-07-02T10:00:00+00:00'};
    const res = pullResponseModifier([], requested);
    expect(res.documents).toEqual([]);
    expect(res.checkpoint).toEqual(requested);
  });

  it('should fall back to the starting checkpoint on an empty first pull', () => {
    expect(pullResponseModifier([]).checkpoint).toEqual(startingPullCheckpoint());
    expect(pullResponseModifier([], null).checkpoint).toEqual(startingPullCheckpoint());
    expect(pullResponseModifier([], {} as any).checkpoint).toEqual(startingPullCheckpoint());
  });

  it('should keep the requested checkpoint when a backfill returns only older documents', () => {
    // A backfill asks for documents granted rather than changed, so a page can be
    // entirely older than the checkpoint. Taking the last one would rewind the
    // replication and re-download everything already here.
    const requested = {id: 'z', updated_at: '2026-07-10T10:00:00+00:00'};
    const backfilled = [doc('a', '2026-01-01T10:00:00+00:00'), doc('b', '2026-02-01T10:00:00+00:00')];

    const res = pullResponseModifier(backfilled, requested);

    expect(res.documents).toEqual(backfilled);
    expect(res.checkpoint).toEqual(requested);
  });

  it('should still advance when the page reaches past the requested checkpoint', () => {
    const requested = {id: 'z', updated_at: '2026-07-10T10:00:00+00:00'};
    const docs = [doc('a', '2026-01-01T10:00:00+00:00'), doc('b', '2026-08-01T10:00:00+00:00')];

    expect(pullResponseModifier(docs, requested).checkpoint).toEqual({
      id: 'b',
      updated_at: '2026-08-01T10:00:00+00:00',
    });
  });

  it('should drop the documents older than the checkpoint from a full page', () => {
    // rxdb asks again while a page is full, and the query has no limit: an overlap
    // filling the page by itself would be asked for forever.
    const requested = {id: 'c', updated_at: '2026-07-10T10:00:00+00:00'};
    const overlap = [doc('a', '2026-07-10T09:58:00+00:00'), doc('b', '2026-07-10T09:59:00+00:00')];
    const fresh = [doc('c', '2026-07-10T10:00:00+00:00'), doc('d', '2026-07-10T10:01:00+00:00')];

    const res = pullResponseModifier([...overlap, ...fresh], requested, 4);

    expect(res.documents).toEqual(fresh);
    expect(res.checkpoint).toEqual({id: 'd', updated_at: '2026-07-10T10:01:00+00:00'});
  });

  it('should keep the overlap when the page is not full', () => {
    const requested = {id: 'c', updated_at: '2026-07-10T10:00:00+00:00'};
    const docs = [doc('a', '2026-07-10T09:58:00+00:00'), doc('c', '2026-07-10T10:00:00+00:00')];

    expect(pullResponseModifier(docs, requested, 4).documents).toEqual(docs);
  });

  it('should keep the requested checkpoint when a full page holds only the overlap', () => {
    const requested = {id: 'c', updated_at: '2026-07-10T10:00:00+00:00'};
    const overlap = [doc('a', '2026-07-10T09:58:00+00:00'), doc('b', '2026-07-10T09:59:00+00:00')];

    const res = pullResponseModifier(overlap, requested, 2);

    expect(res.documents).toEqual([]);
    expect(res.checkpoint).toEqual(requested);
  });

  it('should not rewind across repeated empty pulls', () => {
    let checkpoint = pullResponseModifier([doc('a', '2026-07-01T10:00:00+00:00')]).checkpoint;
    for (let i = 0; i < 5; i++) {
      checkpoint = pullResponseModifier([], checkpoint).checkpoint;
    }
    expect(checkpoint).toEqual({id: 'a', updated_at: '2026-07-01T10:00:00+00:00'});
  });
});

describe('subscriptionQueryBuilder', () => {
  it('should create a subscription sync query for a given collection', () => {
    const collection = collections[0];
    const subscriptionQuery = ` subscription onModel1Changed { model1 { updated_at } } `;
    const query = subscriptionQueryBuilder(collection);
    const queryStr = query.replace(/[\s]+/g, ' ');
    expect(queryStr).toEqual(subscriptionQuery);
  });
});
