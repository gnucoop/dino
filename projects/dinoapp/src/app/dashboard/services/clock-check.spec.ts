import {clockOffset, describeClockDrift, healthUrl} from './clock-check';

describe('clockOffset', () => {
  const server = Date.parse('Thu, 03 Dec 2026 16:53:51 GMT');

  it('is close to zero when the clocks agree', () => {
    const offset = clockOffset(server + 300, server + 700, 'Thu, 03 Dec 2026 16:53:51 GMT');
    expect(offset).toBe(0);
  });

  it('is positive when the device is ahead, negative when behind', () => {
    const hour = 3600 * 1000;
    expect(clockOffset(server + hour, server + hour + 1000, 'Thu, 03 Dec 2026 16:53:51 GMT')).toBe(
      hour,
    );
    expect(clockOffset(server - hour, server - hour + 1000, 'Thu, 03 Dec 2026 16:53:51 GMT')).toBe(
      -hour,
    );
  });

  it('cannot tell without a readable Date header', () => {
    expect(clockOffset(server, server + 100, null)).toBeNull();
    expect(clockOffset(server, server + 100, 'not a date')).toBeNull();
  });

  it('does not trust a long round trip', () => {
    expect(clockOffset(server, server + 20000, 'Thu, 03 Dec 2026 16:53:51 GMT')).toBeNull();
  });
});

describe('describeClockDrift', () => {
  it('says nothing within tolerance or when unknown', () => {
    expect(describeClockDrift(null)).toBeNull();
    expect(describeClockDrift(90 * 1000)).toBeNull();
    expect(describeClockDrift(-90 * 1000)).toBeNull();
  });

  it('words the drift in the largest readable unit', () => {
    expect(describeClockDrift(5 * 60000)).toEqual({direction: 'ahead', amount: 5, unit: 'minute'});
    expect(describeClockDrift(-3 * 3600000)).toEqual({
      direction: 'behind',
      amount: 3,
      unit: 'hour',
    });
    expect(describeClockDrift(-2 * 86400000)).toEqual({
      direction: 'behind',
      amount: 2,
      unit: 'day',
    });
  });
});

describe('healthUrl', () => {
  it('points at the health probe of the GraphQL host', () => {
    expect(healthUrl('https://api.example.test/v1/graphql')).toBe(
      'https://api.example.test/healthz',
    );
  });

  it('has none for a placeholder or a missing endpoint', () => {
    expect(healthUrl('__SYNC_GRAPHQL_URL__')).toBeNull();
    expect(healthUrl('')).toBeNull();
    expect(healthUrl(undefined)).toBeNull();
  });
});
