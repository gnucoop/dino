/**
 * The metric links a record can carry, in the order the row shows them.
 */
export const RECORD_METRICS = ['project', 'location', 'area', 'case', 'organization'] as const;

export type RecordMetric = typeof RECORD_METRICS[number];

/**
 * The metric links of a record or a report: both carry the same five.
 */
export type RecordMetricRefs = Partial<Record<`${RecordMetric}_ref_id`, string | null>>;

/**
 * One piece of context under a record: a metric it is linked to.
 */
export interface RecordChip {
  metric: RecordMetric;
  icon: string;
  name: string;
}

/**
 * The metric ids a record links to, for the metrics the instance has active.
 * @param record The record
 * @param active The active metric names
 */
export function recordMetricIds(
  record: RecordMetricRefs,
  active: ReadonlySet<string>,
): {metric: RecordMetric; id: string}[] {
  return RECORD_METRICS.filter(metric => active.has(metric))
    .map(metric => ({metric, id: record[`${metric}_ref_id`] ?? ''}))
    .filter(ref => ref.id !== '');
}

/**
 * The chips of a record. A link whose metric the device cannot read (deleted,
 * or outside the user's scope) is left out rather than shown as an id.
 * @param refs The record's metric links
 * @param names The known metric names, keyed by `${metric}:${id}`
 * @param icons The icon of each metric
 */
export function recordChips(
  refs: {metric: RecordMetric; id: string}[],
  names: ReadonlyMap<string, string>,
  icons: ReadonlyMap<string, string>,
): RecordChip[] {
  return refs
    .map(({metric, id}) => ({
      metric,
      icon: icons.get(metric) ?? 'label',
      name: names.get(`${metric}:${id}`)?.trim() ?? '',
    }))
    .filter(chip => chip.name !== '');
}
