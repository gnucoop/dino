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
