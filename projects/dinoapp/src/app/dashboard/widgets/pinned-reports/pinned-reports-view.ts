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
