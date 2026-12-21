/**
 * @license
 * Copyright (C) Gnucoop soc. coop.
 *
 * This file is part of the Dino (dino).
 *
 * Dino (dino) is free software: you can redistribute it and/or
 * modify it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the License,
 * or (at your option) any later version.
 *
 * Dino (dino) is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero
 * General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Dino (dino).
 * If not, see http://www.gnu.org/licenses/.
 *
 */

import {isDevMode} from '@angular/core';
import {
  lastOfArray,
  RxCollection,
  RxDocumentData,
  RxGraphQLReplicationPullQueryBuilder,
  RxGraphQLReplicationPushQueryBuilder,
  RxReplicationWriteToMasterRow,
} from 'rxdb';
import {PullQueryContextChecks} from './data-create-collection-request';
import {PermissionContext} from './data-permission-interface';

import {DataServiceSyncOptions} from './data-service-config';
import {Model} from './model';
import {PullGrantsDiff} from './pull-grants';
import {PullQueryExtraParams} from './pull-query-extra-params';
import {PushQueryExtraParams} from './push-query-extra-params';

const MAX_ITERATIONS = 100;

/**
 * How many documents share one field of a push mutation, and the `_or` of its conflict guard.
 */
export const PUSH_GUARD_CHUNK_SIZE = 100;

/**
 * How far before the checkpoint a pull reaches back, in milliseconds.
 *
 * The server stamps `updated_at` with `NOW()`, which is the time its transaction started, not
 * the time it committed. A slow write therefore becomes visible with a stamp older than writes
 * that committed before it: a client that pulled one of those in the meantime holds a
 * checkpoint past the slow write, and `updated_at >= checkpoint` would never return it. Asking
 * again for what changed shortly before the checkpoint catches any write whose transaction
 * lasted less than this. The documents pulled twice are the same server version as the local
 * one, and rxdb leaves them alone.
 */
export const PULL_CHECKPOINT_OVERLAP_MS = 5 * 60 * 1000;

/**
 * A timestamp as the server writes it, ending with a UTC offset (`+00:00`). The app stamps its
 * own writes with `toISOString()`, which ends with `Z`.
 */
const SERVER_TIMESTAMP = /[+-]\d{2}:\d{2}$/;

const SYNC_IGNORED_PROPERTIES = ['_rev', '_attachments', '_id', '_meta'];
const UPDATE_IGNORED_PROPERTIES = [...SYNC_IGNORED_PROPERTIES, 'id'];

/**
 * Builds a GraphQL query used to pull documents belonging to a given collection in pull sync.
 * @param collection The collection to be synced.
 * @param options The data service sync options.
 * @param params Option extra parameters to be included in the query.
 */
export function pullQueryBuilder<T extends Model = Model>(
  collection: RxCollection,
  options: DataServiceSyncOptions,
  extraParams?: PullQueryExtraParams,
): RxGraphQLReplicationPullQueryBuilder<RxDocumentData<T>> {
  return (doc: RxDocumentData<T> | null | undefined) => {
    /**
     * If there's no checkpoint document pulled, we start from the beginning.
     * Otherwise, pull happens for all docs updated since `PULL_CHECKPOINT_OVERLAP_MS` before
     * the checkpoint. Only the query reaches back: the checkpoint itself is not moved.
     * Once the overlap is closed (see {@link isPullOverlapClosed}) the pull resumes right
     * after the checkpoint document instead, the ties on its `updated_at` broken by id.
     */
    const checkpoint = doc as unknown as PullCheckpoint | null | undefined;
    let sinceCheckpoint: {[key: string]: unknown};
    if (checkpoint == null) {
      sinceCheckpoint = {updated_at: {_gte: `${new Date(0).toUTCString()}`}};
    } else if (isPullOverlapClosed(checkpoint)) {
      // The exact stamp, not a Date: `toUTCString()` drops the milliseconds and Postgres
      // keeps microseconds, so `_eq` would never match.
      sinceCheckpoint = {
        _or: [
          {updated_at: {_gt: checkpoint.updated_at}},
          {updated_at: {_eq: checkpoint.updated_at}, id: {_gt: checkpoint.id}},
        ],
      };
    } else {
      const checkpointTime = new Date(checkpoint.updated_at).getTime();
      const since = new Date(Math.max(0, checkpointTime - PULL_CHECKPOINT_OVERLAP_MS));
      sinceCheckpoint = {updated_at: {_gte: `${since.toUTCString()}`}};
    }
    extraParams = extraParams || {};
    const currentChecks = extraParams.where || {};
    // Without a backfill this is what it has always been: the current checks, and
    // everything changed since the checkpoint.
    //
    // With one, the checkpoint condition moves inside an `_or` that also admits the
    // documents just granted, and the whole thing stays inside the `_and` of the
    // current checks. A document has to satisfy the permissions either way: the
    // backfill widens what the checkpoint hides, never what the permissions hide.
    // A closed overlap's `_or` goes inside the `_and` too, where it cannot meet an `_or` of the
    // current checks.
    const currentAnd = (currentChecks as {_and?: any[]})._and || [];
    let where: {[key: string]: unknown};
    if (extraParams.backfillWhere != null) {
      where = {
        ...currentChecks,
        _and: [...currentAnd, {_or: [sinceCheckpoint, extraParams.backfillWhere]}],
      };
    } else if (sinceCheckpoint['_or'] != null) {
      where = {...currentChecks, _and: [...currentAnd, sinceCheckpoint]};
    } else {
      where = {...currentChecks, ...sinceCheckpoint};
    }
    const fields = extraParams.fields || getCollectionFields(collection);
    const query = `{
        ${collection.name}(
          where: ${JSON.stringify(where)},
          order_by: [{updated_at: asc}, {id: asc}]
        ) {
          ${fields.join(' ')}
        }
      }`;
    const unquotedQuery = query.replace(/"([^"]+)":/g, '$1:');
    const variables = {};
    return {query: unquotedQuery, variables};
  };
}

/**
 * The checkpoint used to resume a pull replication.
 */
export interface PullCheckpoint {
  id: string;
  updated_at: string;
  /**
   * Server time of a pull made at or after this checkpoint, from the `Date` header of its
   * response. Absent when unknown, which keeps the overlap open.
   */
  pulledAt?: string;
}

/**
 * Whether a pull can start right after the checkpoint, without reaching back.
 *
 * The overlap is there for writes whose transaction was still open when the checkpoint was
 * pulled. A write stamped before the checkpoint commits within `PULL_CHECKPOINT_OVERLAP_MS` of
 * it, the same assumption the overlap makes, so a pull made that long after the checkpoint
 * saw it, and the overlap of that pull delivered it. From then on the overlap only fetches the
 * same documents again - all of them, at every cycle, after an import whose rows share one
 * stamp - and the pull can resume after the checkpoint document.
 * @param checkpoint The checkpoint the pull starts from
 */
export function isPullOverlapClosed(checkpoint: PullCheckpoint): boolean {
  if (checkpoint.pulledAt == null || !checkpoint.id) {
    return false;
  }
  const pulledAt = new Date(checkpoint.pulledAt).getTime();
  const checkpointTime = new Date(checkpoint.updated_at).getTime();
  if (isNaN(pulledAt) || isNaN(checkpointTime)) {
    return false;
  }
  return pulledAt >= checkpointTime + PULL_CHECKPOINT_OVERLAP_MS;
}

/**
 * The checkpoint a replication starts from when nothing has been pulled yet.
 */
export function startingPullCheckpoint(): PullCheckpoint {
  return {id: '', updated_at: new Date(0).toUTCString()};
}

/**
 * Modifies the GraphQl server response before it's processed by rxDb and synced into the client,
 * by adding a checkpoint from the last updated pulled document.
 *
 * An empty response means "nothing new since the checkpoint we asked from", so that same
 * checkpoint is handed back. Returning the starting checkpoint instead would rewind the
 * replication to the epoch, and the next pull would re-download the whole collection - which is
 * the steady state of a synced app, so the waste would repeat on every replication cycle.
 *
 * The pull reaches back `PULL_CHECKPOINT_OVERLAP_MS` before the checkpoint, so a response
 * normally carries documents older than it. rxdb asks again as long as a response holds at
 * least `pageSize` documents, and the query has no limit: when the documents changed within
 * the overlap fill a page by themselves, every further request would return the same page.
 * A full page is therefore handed over without the documents older than the checkpoint -
 * the pull then behaves as it did before the overlap existed. Leave `pageSize` out while a
 * backfill is pending: its documents are older than the checkpoint on purpose.
 *
 * The checkpoint carries the server time of the pull in `pulledAt`, which closes the overlap
 * once it is far enough past the checkpoint (see {@link isPullOverlapClosed}). A page that
 * dropped the overlap did not deliver it, so it does not record its time.
 * @param plainResponse The graphql server response
 * @param requestCheckpoint The checkpoint the pull was requested from, when available
 * @param pageSize The pull batch size of the replication, when the overlap may be dropped
 * @param pulledAt The server time of this pull, when known
 * @returns An object with all documents and a checkpoint
 */
export function pullResponseModifier<T extends Model = Model>(
  plainResponse: RxDocumentData<T>[],
  requestCheckpoint?: PullCheckpoint | null,
  pageSize?: number,
  pulledAt?: string,
): {
  documents: RxDocumentData<T>[];
  checkpoint: PullCheckpoint;
} {
  const docs = withoutOverlapOnFullPage(plainResponse, requestCheckpoint, pageSize);
  const delivered = docs.length === plainResponse.length;
  const lastDoc = lastOfArray(plainResponse);
  if (docs.length === 0 || lastDoc == undefined) {
    return {
      documents: docs,
      checkpoint:
        requestCheckpoint != null && requestCheckpoint.updated_at != null
          ? withPulledAt(requestCheckpoint, delivered ? pulledAt : undefined)
          : startingPullCheckpoint(),
    };
  }
  // The response is ordered by `updated_at` ascending, so the last document is the
  // newest one the page carries. A backfill can fill a page with documents older than
  // the checkpoint - they were granted, not changed - and taking the last one then
  // would rewind the replication and re-download what is already here. The checkpoint
  // only ever moves forward.
  const lastCheckpoint: PullCheckpoint = {id: lastDoc.id, updated_at: lastDoc.updated_at};
  if (
    requestCheckpoint != null &&
    requestCheckpoint.updated_at != null &&
    new Date(lastCheckpoint.updated_at).getTime() < new Date(requestCheckpoint.updated_at).getTime()
  ) {
    return {
      documents: docs,
      checkpoint: withPulledAt(requestCheckpoint, delivered ? pulledAt : undefined),
    };
  }
  if (delivered && pulledAt != null) {
    lastCheckpoint.pulledAt = pulledAt;
  }
  return {documents: docs, checkpoint: lastCheckpoint};
}

/**
 * The same checkpoint with a later pull time, or unchanged when there is none.
 * @param checkpoint The checkpoint kept
 * @param pulledAt The server time of the pull that kept it, when known and delivered
 */
function withPulledAt(checkpoint: PullCheckpoint, pulledAt: string | undefined): PullCheckpoint {
  if (pulledAt == null) {
    return checkpoint;
  }
  const previous = checkpoint.pulledAt != null ? new Date(checkpoint.pulledAt).getTime() : NaN;
  return !isNaN(previous) && previous >= new Date(pulledAt).getTime()
    ? checkpoint
    : {...checkpoint, pulledAt};
}

/**
 * Drops the documents older than the requested checkpoint from a response that fills a
 * page, so that the overlap alone cannot keep rxdb asking for the same page.
 * @param docs The documents of the response, ordered by `updated_at` ascending
 * @param requestCheckpoint The checkpoint the pull was requested from
 * @param pageSize The pull batch size, or nothing to keep every document
 */
function withoutOverlapOnFullPage<T extends Model>(
  docs: RxDocumentData<T>[],
  requestCheckpoint: PullCheckpoint | null | undefined,
  pageSize: number | undefined,
): RxDocumentData<T>[] {
  if (
    pageSize == null ||
    docs.length < pageSize ||
    requestCheckpoint == null ||
    requestCheckpoint.updated_at == null
  ) {
    return docs;
  }
  const checkpointTime = new Date(requestCheckpoint.updated_at).getTime();
  if (isNaN(checkpointTime)) {
    return docs;
  }
  return docs.filter(doc => !(new Date(doc.updated_at).getTime() < checkpointTime));
}

/**
 * Whether a row about to be pushed is a pulled document going back unchanged.
 *
 * rxdb stores a pulled document and the server version it came with in two separate writes. A
 * reload between them leaves the document with no server version, and rxdb then pushes it as a
 * local change: a reload during a first sync sent whole pages back, and the guard let them through,
 * since they carry the server's own `updated_at`, so the server rewrote every row with a new one.
 * Such a row is recognised by its stamp: every local write, deletions included, stamps it with
 * `toISOString()`, so a server stamp means nobody changed it here. The deletion flags tell
 * nothing: a row deleted on the server is pulled with them.
 * @param row The row rxdb hands to the push
 */
export function isPulledEcho<T extends Model>(
  row: RxReplicationWriteToMasterRow<RxDocumentData<T>>,
): boolean {
  const doc = row.newDocumentState;
  return (
    row.assumedMasterState == null &&
    doc != null &&
    typeof doc.updated_at === 'string' &&
    SERVER_TIMESTAMP.test(doc.updated_at)
  );
}

/**
 * Builds a GraphQL query used to push documents belonging to a given collection in pull sync.
 * @param collection The collection to be synced.
 * @param extraParams Option extra parameters to be included in the query.
 */
export function pushQueryBuilder<T extends Model = Model>(
  collection: RxCollection,
  extraParams?: PushQueryExtraParams,
): RxGraphQLReplicationPushQueryBuilder {
  const ucfCollectionName = ucfirst(collection.name);
  const updateFields = getCollectionUpdateFields(collection);
  return (rows: RxReplicationWriteToMasterRow<RxDocumentData<T>>[]) => {
    const docs = (rows ?? []).filter(row => row != null && !isPulledEcho(row));
    if (docs.length <= 0) {
      return {query: '', variables: {}};
    }
    if (isDevMode()) {
      console.log(
        `INSERT ${collection.name} (${docs.length}):`,
        docs,
        docs[0].assumedMasterState?.updated_at,
      );
    }
    // let documents: RxReplicationWriteToMasterRow<T>[] = docs;
    // documents.forEach(dc => delete dc['_meta']);
    extraParams = extraParams || {};
    const newDocs = docs.map(dc => {
      if (extraParams != null && extraParams.docModifier) {
        return extraParams.docModifier(dc.newDocumentState);
      }
      return dc.newDocumentState;
    });

    // An existing row is overwritten only by a local version at least as recent as it, each
    // row judged by its own `updated_at`. The guard used to take the first document's for the
    // whole batch, and rxdb puts the new documents first and the edits in the order they were
    // made: a backlog of edits was checked against the oldest one - a newer edit was dropped in
    // silence when the row had changed on the server since - and a backlog that also created a
    // document against that one, letting old edits overwrite newer server changes.
    //
    // Postgres evaluates the `_or` for every conflicting row, so the rows go in chunks, each
    // its own field of the same mutation: Hasura runs them in one transaction, and the cost
    // stays linear instead of quadratic in the size of the batch.
    const fields: string[] = [];
    const params: string[] = [];
    const variables: {[name: string]: unknown} = {};
    for (let start = 0; start < docs.length; start += PUSH_GUARD_CHUNK_SIZE) {
      const chunk = docs.slice(start, start + PUSH_GUARD_CHUNK_SIZE);
      const index = start / PUSH_GUARD_CHUNK_SIZE;
      const variable = index === 0 ? 'docs' : `docs_${index}`;
      const alias = index === 0 ? '' : `insert_${collection.name}_${index}: `;
      const rowGuards = {
        _or: chunk.map(dc => ({
          id: {_eq: dc.newDocumentState.id},
          updated_at: {_lte: `${dc.newDocumentState.updated_at}`},
        })),
      };
      const where = extraParams.where != null ? {_and: [extraParams.where, rowGuards]} : rowGuards;
      params.push(`$${variable}: [${collection.name}_insert_input!]!`);
      fields.push(`
        ${alias}insert_${collection.name}(
          objects: $${variable},
          on_conflict: {
            constraint: ${collection.name}_pkey,
            update_columns: [${updateFields.join(', ')}],
            where: ${JSON.stringify(where)}
        })
        {
          affected_rows
          returning {id}
        }`);
      variables[variable] = newDocs.slice(start, start + PUSH_GUARD_CHUNK_SIZE);
    }

    const query = `
      mutation Insert${ucfCollectionName}(${params.join(', ')}) {${fields.join('')}
      }
    `;
    const unquotedQuery = query.replace(/"([^"]+)":/g, '$1:');
    return {query: unquotedQuery, variables};
  };
}

/**
 * The rows of a push mutation that the server did not write.
 *
 * A row skipped by the conflict guard - its server version is newer, or the role's update
 * filter excludes it - is not an error for Hasura. `affected_rows` counts what was written,
 * whatever the role may read; `returning` lists only the rows the role can select, which
 * leaves out a `form_data` pushed with `create` and no `view`, or a metric whose grant comes
 * at the commit. So the count is exact, while `ids` - the rows sent and not returned - can
 * also hold rows that were written but cannot be read.
 * @param variables The variables of the push mutation, one array of documents per field
 * @param data The `data` of the response, one `{affected_rows, returning: [{id}]}` per field
 */
export function refusedPushRows(
  variables: {[name: string]: unknown} | null | undefined,
  data: {[field: string]: unknown} | null | undefined,
): {count: number; ids: string[]} {
  const none = {count: 0, ids: []};
  if (variables == null || data == null) {
    return none;
  }
  let affected = 0;
  const returned = new Set<string>();
  for (const field of Object.values(data)) {
    const result = field as {affected_rows?: unknown; returning?: {id?: unknown}[]} | null;
    // An unknown shape reports nothing rather than every row.
    if (typeof result?.affected_rows !== 'number') {
      return none;
    }
    affected += result.affected_rows;
    (Array.isArray(result.returning) ? result.returning : []).forEach(row => {
      if (row?.id != null) {
        returned.add(String(row.id));
      }
    });
  }
  const sent: string[] = [];
  for (const docs of Object.values(variables)) {
    if (Array.isArray(docs)) {
      (docs as {id?: unknown}[]).forEach(doc => {
        if (doc?.id != null) {
          sent.push(String(doc.id));
        }
      });
    }
  }
  const count = sent.length - affected;
  if (count <= 0) {
    return none;
  }
  return {count, ids: sent.filter(id => !returned.has(id))};
}

/**
 * Modifies the GraphQl server response after push sync has sent data.
 *
 * The replication protocol reads the return value of the push handler as the list of
 * CONFLICTING master documents, and resolves each of them by overwriting the local document
 * with the master state it was handed. The upsert's `returning {id}` lists the rows that
 * WERE written, i.e. the ones that did not conflict, so handing them back made rxdb replace
 * every successfully pushed document with `{id}` alone, losing all the other fields until
 * the next pull happened to rewrite it. Rows the server refused (skipped by the
 * `updated_at: {_lte: ...}` guard of the upsert) are absent from `returning`, so they were
 * never reported as conflicts either way: an empty list is the correct value here. They are
 * found by {@link refusedPushRows} instead, since this modifier sees only the first field of the
 * response.
 * @param _plainResponse The graphql server response, not needed to detect conflicts
 * @returns An empty array, meaning this push had no conflicts to resolve
 */
export function pushResponseModifier<T extends Model = Model>(
  _plainResponse: RxDocumentData<T>[],
): RxDocumentData<T>[] {
  return [];
}

/**
 * Builds a change subscription query for a given collection.
 * @param collection The collection.
 */
export function subscriptionQueryBuilder(collection: RxCollection): string {
  const ucfCollectionName = ucfirst(collection.name);
  return `
      subscription on${ucfCollectionName}Changed {
        ${collection.name} {
          updated_at
        }
      }
    `;
}

/**
 * Returns the collections list ordered for sync purposes. First you will find collections with no
 * external references, then all others collections with external references already present in the
 * sorted list.
 * @param collections The list of collections to sort.
 */
export function syncOrderedCollections(collections: RxCollection[]): RxCollection[] {
  let toSort = [...collections];
  let sorted = [] as RxCollection[];
  let iteration = 0;
  let deps = [] as string[];
  while (iteration < MAX_ITERATIONS) {
    const {satisfied, unsatisfied} = findSatisfiedDeps(toSort, deps);
    toSort = unsatisfied;
    sorted = [...sorted, ...satisfied];
    deps = sorted.map(collection => collection.name);
    iteration++;
  }
  return sorted;
}

/**
 * Generates the 'where' attribute object of a PullQueryExtraParams object
 * @param context The current permission context
 * @param checks The attributes of the context on which to perform the checks
 */
export function generateSyncPullChecks(
  context: PermissionContext,
  checks: PullQueryContextChecks,
): {_and: {[key: string]: any}[]} {
  let where: {_and: {[key: string]: any}[]} = {_and: []};
  for (let checkObj of checks) {
    switch (checkObj.checkName) {
      case 'user_data':
        if (checkObj.checkKey === 'notification') {
          const ntf = generateSyncPullNotificationsChecks(context[checkObj.checkName].id);
          where._and.push(...ntf);
        }
        break;
      case 'user_metrics':
        const mts = generateSyncPullMetricChecks(context[checkObj.checkName], checkObj.checkKey);
        where._and.push(...mts);
        break;
      case 'user_form_schemas':
      case 'user_report_schemas':
        const fschemas = generateSyncPullSchemaChecks(
          context[checkObj.checkName],
          checkObj.checkKey,
        );
        where._and.push(...fschemas);
        break;
      default:
        break;
    }
  }
  return where;
}

/**
 * Builds the where condition asking for the documents a collection is now allowed to
 * see and did not ask for before, because they were granted rather than changed.
 *
 * The conditions are joined with `_or`, and that is the whole point: the current filter
 * joins the dimensions with `_and` - a form data has to pass the schema check *and* the
 * check of every metric type - which is right for "what may I see", and wrong for "what
 * has just been opened to me". Reusing {@link generateSyncPullChecks} on the diff would
 * ask for the documents that sit in a new schema *and* in a new project *and* in a new
 * area at once: almost always none of them.
 *
 * @param diff The ids granted since the last recorded session.
 * @param checks The collection's context checks, which say which field carries each
 * dimension for this collection.
 * @returns The where condition, or null when nothing this collection is filtered by has
 * widened - in which case the collection gets no backfill at all.
 */
export function generateBackfillWhere(
  diff: PullGrantsDiff,
  checks: PullQueryContextChecks,
): {_or: {[key: string]: any}[]} | null {
  const conditions: {[key: string]: any}[] = [];

  for (const checkObj of checks) {
    switch (checkObj.checkName) {
      case 'user_form_schemas':
      case 'user_report_schemas': {
        const ids =
          checkObj.checkName === 'user_form_schemas' ? diff.formSchemas : diff.reportSchemas;
        if (ids.length) {
          // No `checkKey` means the collection *is* the schema collection, matched on
          // its own id; with one, it is a collection referencing the schema.
          conditions.push({[checkObj.checkKey ?? 'id']: {_in: ids}});
        }
        break;
      }
      case 'user_metrics': {
        if (checkObj.checkKey) {
          // The metric collection itself: `checkKey` names the metric type, and the
          // documents are matched on their own id.
          const ids = diff.metrics[checkObj.checkKey];
          if (ids != null && ids.length) {
            conditions.push({id: {_in: ids}});
          }
          break;
        }
        // A collection referencing metrics of every type - form data, report data -
        // one condition per type that widened. No `_is_null` branch here: a document
        // with no reference was visible already, so it is not something newly granted.
        for (const metricType of Object.keys(diff.metrics)) {
          const ids = diff.metrics[metricType];
          if (ids.length) {
            conditions.push({[`${metricType}_ref_id`]: {_in: ids}});
          }
        }
        break;
      }
      default:
        break;
    }
  }

  return conditions.length ? {_or: conditions} : null;
}

/**
 * Generates 'and' conditions for notifications checks
 * @param userSchemas The context user schemas
 * @returns The conditions
 */
function generateSyncPullNotificationsChecks(userDataId: string | null): {
  [key: string]: any;
}[] {
  if (userDataId == null) {
    return [];
  }
  let whereAndConditions: {[key: string]: any}[] = [];
  const wObj: {[key: string]: any} = {
    _or: [{'recipients': {_contains: userDataId}}, {'recipients': {_contains: 'all'}}],
  };
  whereAndConditions.push(wObj);

  return whereAndConditions;
}

/**
 * Generates 'and' conditions for schemas checks
 * @param userSchemas The context user schemas
 * @returns The conditions
 */
function generateSyncPullSchemaChecks(
  userSchemas: Set<string> | null,
  checkKey?: string,
): {
  [key: string]: any;
}[] {
  if (userSchemas == null || userSchemas.has('all')) {
    return [];
  }
  let whereAndConditions: {[key: string]: any}[] = [];
  const wObj: {[key: string]: any} = {[checkKey ?? 'id']: {_in: [...userSchemas]}};
  whereAndConditions.push(wObj);

  return whereAndConditions;
}

/**
 * Generates 'and' conditions for metric checks
 * @param userMetrics The context user metrics
 * @returns The conditions
 */
function generateSyncPullMetricChecks(
  userMetrics: {[key: string]: string[]} | null,
  checkKey?: string,
): {
  [key: string]: any;
}[] {
  if (userMetrics == null) {
    return [];
  }

  let whereAndConditions: {[key: string]: any}[] = [];

  if (checkKey && userMetrics[checkKey] != null) {
    if (!userMetrics[checkKey].includes('all')) {
      const wObj: {[key: string]: any} = {
        _or: [{id: {_in: userMetrics[checkKey]}}],
      };
      whereAndConditions.push(wObj);
    }
  } else {
    const mtKeys = Object.keys(userMetrics);
    for (let mtKey of mtKeys) {
      if (!userMetrics[mtKey].includes('all')) {
        const wObj: {[key: string]: any} = {
          _or: [{[checkKey ?? `${mtKey}_ref_id`]: {_in: userMetrics[mtKey]}}],
        };
        if (!checkKey) {
          wObj['_or'].push({[`${mtKey}_ref_id`]: {_is_null: true}});
        }
        whereAndConditions.push(wObj);
      }
    }
  }

  return whereAndConditions;
}

/**
 * Returns true if the all the collection depencencies newDeps are already satisfied.
 * @param newDeps Collection dependencies to be checked.
 * @param deps Current satisfied dependencies.
 */
function depsAreSatisfied(newDeps: string[], deps: string[]): boolean {
  for (let dep of newDeps) {
    if (deps.indexOf(dep) === -1) {
      return false;
    }
  }
  return true;
}

/**
 * Returns an array of collection names referenced by the given properties object.
 * @param properties
 */
function findDeps(properties: {[key: string]: any}): string[] {
  const deps = [] as string[];
  for (let key in properties) {
    const property = properties[key];
    if (isObject(property)) {
      if (property.hasOwnProperty('ref') && property.ref != null) {
        deps.push(property.ref);
      } else {
        const propDeps = findDeps(property);
        for (let propDep of propDeps) {
          if (deps.indexOf(propDep) === -1) {
            deps.push(propDep);
          }
        }
      }
    }
  }
  return deps;
}

/**
 * Given an array of collections and an array of satisfied depencies returns an object containing
 * the input collections split in two arrays, one containing all the collections whose dependencies
 * are already satisfied, and the other containing all the collections that have unmet dependencies.
 * @param collections The input array of collections.
 * @param deps The dependencies already satisfied.
 */
function findSatisfiedDeps(
  collections: RxCollection[],
  deps: string[],
): {satisfied: RxCollection[]; unsatisfied: RxCollection[]} {
  const unsatisfied = [] as RxCollection[];
  const satisfied = [] as RxCollection[];
  collections.forEach(collection => {
    const collectionDeps = findDeps(collection.schema.jsonSchema.properties);
    if (depsAreSatisfied(collectionDeps, deps)) {
      satisfied.push(collection);
    } else {
      unsatisfied.push(collection);
    }
  });
  return {satisfied, unsatisfied};
}

/**
 * Returns an array containing the input collection field names.
 * @param collection The input collection.
 */
function getCollectionFields(collection: RxCollection): string[] {
  return Object.keys(collection.schema.jsonSchema.properties).filter(
    property => SYNC_IGNORED_PROPERTIES.indexOf(property) === -1,
  );
}

/**
 * Returns an array containing the collection fields to be updated.
 * @param collection The input collection.
 */
function getCollectionUpdateFields(collection: RxCollection): string[] {
  return Object.keys(collection.schema.jsonSchema.properties).filter(
    property => UPDATE_IGNORED_PROPERTIES.indexOf(property) === -1,
  );
}

/**
 * Returns true if the parameter is a plain object.
 * @param variable The parameter to test.
 */
function isObject(variable: any): boolean {
  return Object.prototype.toString.call(variable) === '[object Object]';
}

/**
 * Returns a string with the first character of str capitalized, if that character is alphabetic.
 * @param str The input string.
 */
function ucfirst(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
