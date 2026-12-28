import {absoluteUrl, formBars, isoDay, periodStarts} from './admin-view';

describe('periodStarts', () => {
  it('starts the week on Monday and the month on the 1st', () => {
    // Thursday 3 December 2026
    expect(periodStarts(new Date(2026, 11, 3, 15))).toEqual({
      week: '2026-11-30',
      month: '2026-12-01',
    });
  });

  it('counts a Sunday in the week that began the Monday before', () => {
    expect(periodStarts(new Date(2026, 11, 6)).week).toBe('2026-11-30');
  });

  it('counts a Monday as the first day of its own week', () => {
    expect(periodStarts(new Date(2026, 10, 30)).week).toBe('2026-11-30');
  });

  it('writes days as created_at stores them', () => {
    expect(isoDay(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('formBars', () => {
  const forms = [
    {id: 'a', label: 'Audio', records: 7},
    {id: 'b', label: 'Anagrafica', records: 1010},
    {id: 'c', label: 'Empty', records: 0},
    {id: 'd', label: 'Feedbacks', records: 505},
  ];

  it('orders by records, leaves out empty forms and scales to the largest', () => {
    expect(formBars(forms)).toEqual([
      {id: 'b', label: 'Anagrafica', records: 1010, share: 100},
      {id: 'd', label: 'Feedbacks', records: 505, share: 50},
      {id: 'a', label: 'Audio', records: 7, share: 1},
    ]);
  });

  it('keeps at most the given number of forms', () => {
    expect(formBars(forms, 1).map(f => f.id)).toEqual(['b']);
  });
});

describe('absoluteUrl', () => {
  it('makes menu routes absolute', () => {
    expect(absoluteUrl('metrics')).toBe('/metrics');
    expect(absoluteUrl('/users')).toBe('/users');
  });
});
