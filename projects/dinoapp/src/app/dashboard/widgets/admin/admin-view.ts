/**
 * How many forms the "records per form" list shows.
 */
export const MAX_FORM_BARS = 8;

/**
 * One line of the "records per form" list.
 */
export interface FormBar {
  id: string;
  label: string;
  records: number;
  /** The bar's length, as a percentage of the largest form. */
  share: number;
}

/**
 * A calendar day as created_at stores it: yyyy-mm-dd, in local time.
 * @param date The day
 */
export function isoDay(date: Date): string {
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The first day of the current week (Monday) and of the current month.
 * @param now Today
 */
export function periodStarts(now: Date): {week: string; month: string} {
  const sinceMonday = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday);
  return {week: isoDay(monday), month: isoDay(new Date(now.getFullYear(), now.getMonth(), 1))};
}

/**
 * The forms with the most records, largest first, each with its bar length.
 * Forms with no records are left out: the "forms with no records" tile counts them.
 * @param forms The forms and their record counts
 * @param max How many to keep
 */
export function formBars(
  forms: {id: string; label: string; records: number}[],
  max: number = MAX_FORM_BARS,
): FormBar[] {
  const kept = forms
    .filter(f => f.records > 0)
    .sort((a, b) => b.records - a.records || a.label.localeCompare(b.label))
    .slice(0, max);
  const top = kept[0]?.records ?? 0;
  return kept.map(f => ({...f, share: top > 0 ? Math.round((f.records / top) * 100) : 0}));
}

/**
 * A route of the app, made absolute: the admin menu stores some without the
 * leading slash, which would resolve under /dashboard.
 * @param url The route
 */
export function absoluteUrl(url: string): string {
  return url.startsWith('/') ? url : `/${url}`;
}
