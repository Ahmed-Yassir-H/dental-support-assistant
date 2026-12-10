import { describe, expect, it } from "vitest";
import { addDays, addMinutes, dayLabel, isIsoDate, localDate, timeLabel, weekday, zonedToUtc } from "@/lib/time";

const NY = "America/New_York";

describe("zonedToUtc", () => {
  it("turns clinic wall-clock time into the right UTC moment in winter and summer", () => {
    expect(zonedToUtc("2026-12-14", "09:00", NY).toISOString()).toBe("2026-12-14T14:00:00.000Z"); // EST, UTC-5
    expect(zonedToUtc("2027-07-05", "09:00", NY).toISOString()).toBe("2027-07-05T13:00:00.000Z"); // EDT, UTC-4
  });

  it("is right on the days the clocks change", () => {
    // 14 March 2027: clocks jump 2:00 -> 3:00. 9:00 that morning is already EDT.
    expect(zonedToUtc("2027-03-14", "09:00", NY).toISOString()).toBe("2027-03-14T13:00:00.000Z");
    // 7 November 2027: clocks go back 2:00 -> 1:00. 9:00 that morning is EST again.
    expect(zonedToUtc("2027-11-07", "09:00", NY).toISOString()).toBe("2027-11-07T14:00:00.000Z");
  });

  it("round-trips with localDate and timeLabel", () => {
    const moment = zonedToUtc("2026-12-31", "17:30", NY);
    expect(localDate(moment, NY)).toBe("2026-12-31");
    expect(timeLabel(moment, NY)).toBe("5:30 pm");
    // 03:30 UTC on 1 January is still 31 December at the clinic.
    expect(localDate(new Date("2027-01-01T03:30:00Z"), NY)).toBe("2026-12-31");
  });
});

describe("calendar helpers", () => {
  it("does date arithmetic on plain dates", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-13", 1)).toBe("2027-03-14");
    expect(weekday("2026-12-13")).toBe(0); // Sunday
    expect(weekday("2026-12-14")).toBe(1); // Monday
    expect(addMinutes("09:30", 45)).toBe("10:15");
    expect(dayLabel("2026-12-14")).toBe("Mon 14 Dec");
  });

  it("only accepts real YYYY-MM-DD dates", () => {
    expect(isIsoDate("2026-12-14")).toBe(true);
    for (const bad of ["2026-13-01", "14/12/2026", "next tuesday", null, 20261214]) expect(isIsoDate(bad)).toBe(false);
  });
});
