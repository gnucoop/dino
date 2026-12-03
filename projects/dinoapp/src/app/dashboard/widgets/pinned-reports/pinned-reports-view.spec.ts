import {orderPinned, suggestReports} from './pinned-reports-view';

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
