/**
 * One day of the "My week" chart.
 */
export interface WeekBar {
  day: string;
  /** The weekday, short, in the user's language: "Mon". */
  label: string;
  records: number;
  /** The bar's height, as a percentage of the busiest day. */
  share: number;
  isToday: boolean;
}

/**
 * Turns the records per day into the bars of the chart.
 * @param days The records per day, oldest first, today last
 * @param locale The locale of the weekday names
 */
export function weekBars(days: {day: string; records: number}[], locale: string): WeekBar[] {
  const max = Math.max(0, ...days.map(d => d.records));
  const weekday = (day: string): string => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
    if (match == null) {
      return '';
    }
    // A calendar day: read at noon UTC and written in UTC, so no time zone moves it.
    const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], 12));
    try {
      return new Intl.DateTimeFormat(locale, {weekday: 'short', timeZone: 'UTC'}).format(date);
    } catch {
      return day.slice(5);
    }
  };
  return days.map((d, i) => ({
    day: d.day,
    label: weekday(d.day),
    records: d.records,
    share: max === 0 ? 0 : Math.round((d.records / max) * 100),
    isToday: i === days.length - 1,
  }));
}
