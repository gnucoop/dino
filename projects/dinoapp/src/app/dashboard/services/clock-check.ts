/**
 * How far the device clock may drift from the server before the dashboard
 * mentions it. Below this, nothing in the sync depends on the difference.
 */
export const CLOCK_TOLERANCE_MS = 2 * 60 * 1000;

/**
 * A measure taken over a longer round trip says too little about when the
 * server read its clock, so it is thrown away.
 */
export const MAX_ROUND_TRIP_MS = 10 * 1000;

/**
 * The URL of the backend's health probe, next to the GraphQL endpoint: cheap,
 * public, and answered with the server's `Date` like every other response.
 * Null when the endpoint is not a usable http(s) URL (backendless, placeholder).
 * @param graphQLUrl The sync GraphQL endpoint
 */
export function healthUrl(graphQLUrl: string | null | undefined): string | null {
  try {
    const url = new URL('/healthz', graphQLUrl ?? '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * How far the device clock is from the server's, in ms: positive when the
 * device is ahead. Null when it cannot be told: no readable `Date` (the
 * backend does not expose it to the app) or a round trip too long to trust.
 *
 * `Date` has whole seconds, so the server's moment is taken half a second
 * after it, and the device's at the middle of the round trip.
 * @param sentAt When the request left, device time
 * @param receivedAt When the answer arrived, device time
 * @param dateHeader The answer's `Date` header
 */
export function clockOffset(
  sentAt: number,
  receivedAt: number,
  dateHeader: string | null | undefined,
): number | null {
  if (!dateHeader || receivedAt < sentAt || receivedAt - sentAt > MAX_ROUND_TRIP_MS) {
    return null;
  }
  const server = Date.parse(dateHeader);
  if (isNaN(server)) {
    return null;
  }
  return (sentAt + receivedAt) / 2 - (server + 500);
}

/**
 * How the dashboard words a clock that is off.
 */
export interface ClockDrift {
  direction: 'ahead' | 'behind';
  amount: number;
  unit: 'minute' | 'hour' | 'day';
}

/**
 * The drift to show, in the largest unit that keeps it readable; null when the
 * clock is within tolerance or the offset is unknown.
 * @param offset The offset from clockOffset
 * @param tolerance The drift accepted silently
 */
export function describeClockDrift(
  offset: number | null,
  tolerance: number = CLOCK_TOLERANCE_MS,
): ClockDrift | null {
  if (offset == null || Math.abs(offset) < tolerance) {
    return null;
  }
  const minutes = Math.abs(offset) / 60000;
  const direction = offset > 0 ? 'ahead' : 'behind';
  if (minutes >= 24 * 60) {
    return {direction, amount: Math.round(minutes / (24 * 60)), unit: 'day'};
  }
  if (minutes >= 60) {
    return {direction, amount: Math.round(minutes / 60), unit: 'hour'};
  }
  return {direction, amount: Math.round(minutes), unit: 'minute'};
}
