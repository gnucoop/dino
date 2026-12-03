/**
 * Orders the pinned reports as the user pinned them, leaving out the ones that
 * are no longer on the device (deleted, or out of the user's scope).
 * @param pins The pinned report_data ids
 * @param found The report_data documents found for them
 */
export function orderPinned<R extends {id: string}>(pins: string[], found: R[]): R[] {
  const byId = new Map(found.map(r => [r.id, r]));
  return pins.map(id => byId.get(id)).filter((r): r is R => r != null);
}

/**
 * The recent reports to offer for pinning: those not pinned already.
 * @param pins The pinned report_data ids
 * @param recent The latest reports, most recent first
 * @param max How many to offer
 */
export function suggestReports<R extends {id: string}>(
  pins: string[],
  recent: R[],
  max: number,
): R[] {
  const pinned = new Set(pins);
  return recent.filter(r => !pinned.has(r.id)).slice(0, max);
}

/**
 * The period a report covers, eg. "1 Jan 2025 – 31 Mar 2025", or "from 1 Jan
 * 2025" when it has no end; null when it has no start, or dates not readable.
 * @param start The report's date_start, yyyy-mm-dd
 * @param end The report's date_end, yyyy-mm-dd
 * @param locale The locale to write the dates in
 */
export function formatPeriod(
  start: string | null | undefined,
  end: string | null | undefined,
  locale: string,
): {start: string; end: string | null} | null {
  // The dates are calendar days: read at noon UTC and written in UTC, so no
  // time zone moves them to the day before or after.
  const day = (value: string | null | undefined): Date | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
    return match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], 12)) : null;
  };
  const from = day(start);
  if (from == null) {
    return null;
  }
  const to = day(end);
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'});
  } catch {
    format = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeZone: 'UTC'});
  }
  return {start: format.format(from), end: to != null ? format.format(to) : null};
}
