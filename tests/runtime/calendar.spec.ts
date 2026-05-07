import { describe, expect, it } from "vitest";

import {
  calendarFromTick,
  DAYS_PER_MONTH,
  formatCalendarDate,
  TICKS_PER_DAY,
  TICKS_PER_MONTH,
  TICKS_PER_YEAR,
} from "../../src/runtime/calendar";

describe("calendar", () => {
  it("derives the first day from tick zero", () => {
    expect(calendarFromTick(0)).toEqual({
      year: 1,
      month: 1,
      week: 1,
      day: 1,
      dayOfMonth: 1,
      dayOfYear: 1,
      hour: 0,
      season: "Spring",
    });
  });

  it("advances days, weeks, months, and years from tick only", () => {
    expect(calendarFromTick(TICKS_PER_DAY - 1).dayOfMonth).toBe(1);
    expect(calendarFromTick(TICKS_PER_DAY).dayOfMonth).toBe(2);
    expect(calendarFromTick(TICKS_PER_DAY * 7).week).toBe(2);
    expect(calendarFromTick(TICKS_PER_MONTH)).toMatchObject({
      year: 1,
      month: 2,
      week: 1,
      day: 1,
      dayOfMonth: 1,
      season: "Spring",
    });
    expect(calendarFromTick(TICKS_PER_YEAR)).toMatchObject({
      year: 2,
      month: 1,
      dayOfYear: 1,
      season: "Spring",
    });
  });

  it("maps 12 months to four seasons", () => {
    expect(calendarFromTick(0).season).toBe("Spring");
    expect(calendarFromTick(TICKS_PER_MONTH * 3).season).toBe("Summer");
    expect(calendarFromTick(TICKS_PER_MONTH * 6).season).toBe("Autumn");
    expect(calendarFromTick(TICKS_PER_MONTH * 9).season).toBe("Winter");
  });

  it("formats the top-bar date with day of month", () => {
    const tick = TICKS_PER_MONTH + (14 - 1) * TICKS_PER_DAY;
    expect(calendarFromTick(tick).dayOfMonth).toBe(14);
    expect(calendarFromTick(tick).day).toBe(((14 - 1) % 7) + 1);
    expect(formatCalendarDate(calendarFromTick(tick))).toBe("Year 1, Spring, Month 2, Day 14");
    expect(DAYS_PER_MONTH).toBe(28);
  });
});
