import {formatPeriod, orderPinned, suggestReports} from './pinned-reports-view';

describe('orderPinned', () => {
  it('follows the pin order and drops the reports no longer found', () => {
    const found = [{id: 'c'}, {id: 'a'}];
    expect(orderPinned(['a', 'b', 'c'], found).map(r => r.id)).toEqual(['a', 'c']);
  });

  it('returns nothing when nothing is pinned', () => {
    expect(orderPinned([], [{id: 'a'}])).toEqual([]);
  });
});

describe('suggestReports', () => {
  const recent = [{id: 'a'}, {id: 'b'}, {id: 'c'}, {id: 'd'}];

  it('leaves out the pinned reports and keeps the list full', () => {
    expect(suggestReports(['a', 'c'], recent, 2).map(r => r.id)).toEqual(['b', 'd']);
  });

  it('offers the latest reports when nothing is pinned', () => {
    expect(suggestReports([], recent, 3).map(r => r.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('formatPeriod', () => {
  it('writes both ends of the period, whatever the time zone', () => {
    expect(formatPeriod('2025-01-01', '2025-03-31', 'en-GB')).toEqual({
      start: '1 Jan 2025',
      end: '31 Mar 2025',
    });
  });

  it('keeps an open period open', () => {
    expect(formatPeriod('2025-01-01', null, 'en-GB')).toEqual({start: '1 Jan 2025', end: null});
  });

  it('has no period without a readable start', () => {
    expect(formatPeriod(null, '2025-03-31', 'en-GB')).toBeNull();
    expect(formatPeriod('not a date', null, 'en-GB')).toBeNull();
  });
});
