import {FormData, FormSchema} from '@dino/core/forms';
import {UnsentState} from '@dino/material/main-nav';

/**
 * Where a record stands, as the "Continue" block shows it.
 */
export type RecordState = 'draft' | 'unsent' | 'sent';

/**
 * True when the record was saved as a draft. `$invalid` is the name drafts had
 * before `dinoinvalid`, still found on records saved by older versions.
 * @param record The record
 */
export function isDraft(record: Pick<FormData, 'data'>): boolean {
  return record.data?.['dinoinvalid'] === true || record.data?.['$invalid'] === true;
}

/**
 * Where a record stands.
 *
 * "Sent" is only a hint: the device knows when the last replication cycle
 * completed, not which documents it pushed. A record changed after that cycle
 * has not been sent; one changed before it has. When the sync state says
 * nothing is waiting, nothing is reported as unsent, whatever the clocks say.
 * @param record The record
 * @param lastSyncAt When the last cycle completed, in epoch ms; null if never
 * @param unsent Whether the device holds changes to send
 */
export function recordState(
  record: Pick<FormData, 'data' | 'updated_at' | 'created_at'>,
  lastSyncAt: number | null,
  unsent: UnsentState,
): RecordState {
  if (isDraft(record)) {
    return 'draft';
  }
  if (unsent === 'none') {
    return 'sent';
  }
  if (lastSyncAt == null) {
    return 'unsent';
  }
  const changedAt = Date.parse(record.updated_at ?? record.created_at ?? '');
  return isNaN(changedAt) || changedAt > lastSyncAt ? 'unsent' : 'sent';
}

/**
 * A short label for a record, from the fields its form names as identifier
 * (the same ones the record lists show first), eg. "Mario Rossi · Kampala".
 * Falls back to null when the form names none or they are all empty.
 * @param record The record
 * @param schema Its form schema
 */
export function recordLabel(
  record: Pick<FormData, 'data'>,
  schema: Pick<FormSchema, 'schema'> | undefined,
): string | null {
  const identifiers = schema?.schema?.stringIdentifier ?? [];
  const parts: string[] = [];
  for (const identifier of identifiers) {
    const values = (identifier.value ?? [])
      .map(field => record.data?.[field])
      .filter(value => value != null && value !== '' && typeof value !== 'object')
      .map(value => `${value}`.trim())
      .filter(value => value !== '');
    if (values.length > 0) {
      parts.push(values.join(' '));
    }
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
