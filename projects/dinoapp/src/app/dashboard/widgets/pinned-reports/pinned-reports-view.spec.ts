import {orderPinned} from './pinned-reports-view';

describe('orderPinned', () => {
  it('follows the pin order and drops the reports no longer found', () => {
    const found = [{id: 'c'}, {id: 'a'}];
    expect(orderPinned(['a', 'b', 'c'], found).map(r => r.id)).toEqual(['a', 'c']);
  });

  it('returns nothing when nothing is pinned', () => {
    expect(orderPinned([], [{id: 'a'}])).toEqual([]);
  });
});
