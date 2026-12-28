import {AjfContext} from '@ajf/core/models';
import {FormData} from '@dino/core/forms';

/**
 * Builds the AJF context the automatic report of a form schema is evaluated against.
 *
 * `automaticReport({schema, id})` reads its records from `forms[id]` and turns them into a
 * dataset with `BUILD_DATASET`, so the report shows exactly the records given here: the
 * caller passes the records that match the active filters, and nothing else filters them.
 * Each record is flattened like the report page does (see `EditReport._populateData`):
 * the answers of `data` at the top level, plus the few record fields a formula may need.
 */
export function buildChartsContext(
  schemaId: string,
  schema: unknown,
  records: FormData[],
): AjfContext {
  const forms = records.map(record => ({
    dino_id: record.id,
    dino_created_at: record.created_at,
    dino_updated_at: record.updated_at,
    ...(record.data ?? {}),
    form_schema_ref_id: record.form_schema_ref_id,
  }));
  return {
    forms: {[schemaId]: forms},
    schemas: {[schemaId]: schema},
  };
}
