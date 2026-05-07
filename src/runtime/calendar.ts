export const TICKS_PER_DAY = 60;
export const DAYS_PER_WEEK = 7;
export const WEEKS_PER_MONTH = 4;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_MONTH = DAYS_PER_WEEK * WEEKS_PER_MONTH;
export const TICKS_PER_MONTH = TICKS_PER_DAY * DAYS_PER_MONTH;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
export const TICKS_PER_YEAR = TICKS_PER_MONTH * MONTHS_PER_YEAR;

export const SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;
export type Season = (typeof SEASONS)[number];

export interface CalendarSnapshot {
  readonly year: number;
  readonly month: number;
  readonly week: number;
  readonly day: number;
  readonly dayOfMonth: number;
  readonly dayOfYear: number;
  readonly hour: number;
  readonly season: Season;
}

export function calendarFromTick(tick: number): CalendarSnapshot {
  const normalizedTick = normalizeTick(tick);
  const year = Math.trunc(normalizedTick / TICKS_PER_YEAR) + 1;
  const tickOfYear = normalizedTick % TICKS_PER_YEAR;
  const dayOfYearIndex = Math.trunc(tickOfYear / TICKS_PER_DAY);
  const monthIndex = Math.trunc(dayOfYearIndex / DAYS_PER_MONTH);
  const dayOfMonthIndex = dayOfYearIndex % DAYS_PER_MONTH;
  const tickOfDay = tickOfYear % TICKS_PER_DAY;

  return {
    year,
    month: monthIndex + 1,
    week: Math.trunc(dayOfMonthIndex / DAYS_PER_WEEK) + 1,
    day: (dayOfMonthIndex % DAYS_PER_WEEK) + 1,
    dayOfMonth: dayOfMonthIndex + 1,
    dayOfYear: dayOfYearIndex + 1,
    hour: Math.trunc((tickOfDay * 24) / TICKS_PER_DAY),
    season: seasonForMonth(monthIndex + 1),
  };
}

export function seasonForMonth(month: number): Season {
  const normalizedMonth = Math.min(MONTHS_PER_YEAR, Math.max(1, Math.trunc(month)));
  if (normalizedMonth <= 3) return "Spring";
  if (normalizedMonth <= 6) return "Summer";
  if (normalizedMonth <= 9) return "Autumn";
  return "Winter";
}

export function seasonIndexForMonth(month: number): number {
  return Math.trunc((Math.min(MONTHS_PER_YEAR, Math.max(1, Math.trunc(month))) - 1) / 3);
}

export function formatCalendarDate(calendar: CalendarSnapshot): string {
  return `Year ${calendar.year}, ${calendar.season}, Month ${calendar.month}, Day ${calendar.dayOfMonth}`;
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}
