import {StorageCheckpoint} from '@dino/core/data';

import {isoDay, periodStarts} from '../widgets/admin/admin-view';

/**
 * How many of the user's latest records the summary keeps, newest first: the
 * "Continue" block shows the first ones, "Start collecting" orders its tiles by them.
 */
export const SUMMARY_RECENT = 50;

/**
 * Below this gap, a second scan waits: on a busy device the changes come in
 * bursts, and one read of thousands of records per burst is plenty.
 */
export const MIN_SCAN_INTERVAL_MS = 60000;

/**
 * How many days "My week" shows, today included.
 */
export const WEEK_DAYS = 7;

/**
 * How many of the records waiting for their files the summary keeps.
 */
export const SUMMARY_PENDING_UPLOADS = 50;

/**
 * Every figure the home dashboard shows about the records on this device, worked
 * out in a single read of the collection.
 */
export interface FormDataSummary {
  /** The day it was computed (yyyy-mm-dd): week and month depend on it. */
  day: string;
  /** The last write the read saw: a later write means the summary is stale. */
  checkpoint: StorageCheckpoint;
  /** Records per form schema id. */
  byForm: Record<string, number>;
  /** Records created since Monday, and since the first of the month. */
  thisWeek: number;
  thisMonth: number;
  /** The active user's records, and how many of them are drafts. */
  ownCount: number;
  ownDrafts: number;
  /** The active user's latest records, newest first. */
  recent: {id: string; form: string}[];
  /** The active user's records created on each of the last `WEEK_DAYS` days, oldest first. */
  ownByDay: {day: string; records: number}[];
  /** How many of the active user's records still hold files not uploaded yet. */
  pendingUploadCount: number;
  /** The latest of them, newest first. */
  pendingUploads: {id: string; form: string}[];
}

/**
 * The fields of a record the summary reads.
 */
export interface SummarizedRecord {
  id: string;
  form_schema_ref_id: string;
  user_data_ref_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  is_deleted?: boolean | null;
  _deleted?: boolean;
  data?: {[key: string]: unknown} | null;
}

/**
 * True for a draft. `$invalid` is the name drafts had before `dinoinvalid`,
 * still found on records saved by older versions.
 * @param record The record
 */
export function isDraft(record: Pick<SummarizedRecord, 'data'>): boolean {
  return record.data?.['dinoinvalid'] === true || record.data?.['$invalid'] === true;
}

/**
 * True when a record still holds files that have not reached the storage: the
 * form sets the flag when it saves them in the record, offline for instance,
 * and the upload clears it.
 * @param record The record
 */
export function hasPendingUploads(record: Pick<SummarizedRecord, 'data'>): boolean {
  return record.data?.['dino_filestoupload'] === true;
}

/**
 * The last `WEEK_DAYS` days, today included, oldest first.
 * @param now Today
 */
export function lastDays(now: Date): string[] {
  return Array.from({length: WEEK_DAYS}, (_, i) =>
    isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (WEEK_DAYS - 1 - i))),
  );
}

/**
 * Works out the summary from the records of the device.
 * @param records Every record, deleted ones included: they are left out here
 * @param userDataId The active user's user_data id, or null when unknown
 * @param now Today
 * @param checkpoint The last write the read saw
 */
export function summarize(
  records: readonly SummarizedRecord[],
  userDataId: string | null,
  now: Date,
  checkpoint: StorageCheckpoint,
): FormDataSummary {
  const {week, month} = periodStarts(now);
  const days = lastDays(now);
  const perDay = new Map(days.map(d => [d, 0]));
  const byForm: Record<string, number> = {};
  const own: SummarizedRecord[] = [];
  let thisWeek = 0;
  let thisMonth = 0;
  let ownDrafts = 0;
  for (const record of records) {
    if (record._deleted === true || record.is_deleted === true) {
      continue;
    }
    if (record.form_schema_ref_id != null) {
      byForm[record.form_schema_ref_id] = (byForm[record.form_schema_ref_id] ?? 0) + 1;
    }
    // created_at holds the day only, so a string comparison on it is a date one.
    const created = record.created_at ?? '';
    if (created >= month) {
      thisMonth++;
      if (created >= week) {
        thisWeek++;
      }
    }
    if (userDataId != null && record.user_data_ref_id === userDataId) {
      own.push(record);
      if (isDraft(record)) {
        ownDrafts++;
      }
      const createdDay = created.slice(0, 10);
      if (perDay.has(createdDay)) {
        perDay.set(createdDay, perDay.get(createdDay)! + 1);
      }
    }
  }
  const changed = (r: SummarizedRecord) => r.updated_at ?? r.created_at ?? '';
  const newestFirst = own.sort((a, b) =>
    changed(a) < changed(b) ? 1 : changed(a) > changed(b) ? -1 : 0,
  );
  const ref = (r: SummarizedRecord) => ({id: r.id, form: r.form_schema_ref_id});
  const recent = newestFirst.slice(0, SUMMARY_RECENT).map(ref);
  const pending = newestFirst.filter(hasPendingUploads);
  return {
    day: isoDay(now),
    checkpoint,
    byForm,
    thisWeek,
    thisMonth,
    ownCount: own.length,
    ownDrafts,
    recent,
    ownByDay: days.map(day => ({day, records: perDay.get(day)!})),
    pendingUploadCount: pending.length,
    pendingUploads: pending.slice(0, SUMMARY_PENDING_UPLOADS).map(ref),
  };
}

/**
 * Whether a summary still holds: computed today, and nothing written since.
 * @param summary The summary, if any
 * @param now Today
 * @param changedSince True when a record was written after the summary's checkpoint
 */
export function summaryIsCurrent(
  summary: FormDataSummary | null,
  now: Date,
  changedSince: boolean,
): boolean {
  return summary != null && summary.day === isoDay(now) && !changedSince;
}

/**
 * How long a scan must wait so that two scans are at least `MIN_SCAN_INTERVAL_MS` apart.
 * @param lastScanAt When the previous scan ended (ms), or null for none
 * @param now The current time (ms)
 */
export function scanDelay(lastScanAt: number | null, now: number): number {
  return lastScanAt == null ? 0 : Math.max(0, lastScanAt + MIN_SCAN_INTERVAL_MS - now);
}

/**
 * The localStorage key of a user's summary on an instance.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id
 */
export function summaryCacheKey(instanceName: string, userDataId: string): string {
  return `dino_dashboard_summary_${instanceName}_${userDataId}`;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Blocked storage: the dashboard then reads the records on every visit.
    return null;
  }
}

function isSummary(value: unknown): value is FormDataSummary {
  const s = value as FormDataSummary;
  return (
    s != null &&
    typeof s === 'object' &&
    typeof s.day === 'string' &&
    s.checkpoint != null &&
    typeof s.checkpoint.id === 'string' &&
    typeof s.checkpoint.lwt === 'number' &&
    s.byForm != null &&
    typeof s.byForm === 'object' &&
    typeof s.thisWeek === 'number' &&
    typeof s.thisMonth === 'number' &&
    typeof s.ownCount === 'number' &&
    typeof s.ownDrafts === 'number' &&
    Array.isArray(s.recent) &&
    Array.isArray(s.ownByDay) &&
    typeof s.pendingUploadCount === 'number' &&
    Array.isArray(s.pendingUploads)
  );
}

/**
 * Reads the summary saved on the last visit, so the dashboard shows its figures
 * at once. It is only ever displayed: nothing about the data is decided on it.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id; null reads nothing
 */
export function readSummaryCache(
  instanceName: string | null | undefined,
  userDataId: string | null,
): FormDataSummary | null {
  const store = storage();
  if (store == null || !instanceName || userDataId == null) {
    return null;
  }
  try {
    const raw = store.getItem(summaryCacheKey(instanceName, userDataId));
    const parsed = raw == null ? null : JSON.parse(raw);
    return isSummary(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Saves the summary for the next visit.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id; null saves nothing
 * @param summary The summary
 */
export function writeSummaryCache(
  instanceName: string | null | undefined,
  userDataId: string | null,
  summary: FormDataSummary,
): void {
  const store = storage();
  if (store == null || !instanceName || userDataId == null) {
    return;
  }
  try {
    store.setItem(summaryCacheKey(instanceName, userDataId), JSON.stringify(summary));
  } catch {
    // Quota or blocked storage: the next visit reads the records again.
  }
}
