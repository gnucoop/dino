import {weekBars} from './my-week-view';

describe('weekBars', () => {
  const days = [
    {day: '2025-12-08', records: 2},
    {day: '2025-12-09', records: 0},
    {day: '2025-12-10', records: 4},
  ];

  it('sizes each bar against the busiest day', () => {
    expect(weekBars(days, 'en').map(b => b.share)).toEqual([50, 0, 100]);
  });

  it('names the weekdays in the language, and marks today', () => {
    const bars = weekBars(days, 'en');
    expect(bars.map(b => b.label)).toEqual(['Mon', 'Tue', 'Wed']);
    expect(bars.map(b => b.isToday)).toEqual([false, false, true]);
    expect(weekBars(days, 'it')[0].label).toBe('lun');
  });

  it('draws empty bars on a week with no records', () => {
    expect(weekBars([{day: '2025-12-08', records: 0}], 'en')[0].share).toBe(0);
  });
});
