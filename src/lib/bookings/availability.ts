// Works out which appointment times are free.
//
// 1. Candidate times come from the clinic's rules alone (pure function, easy
//    to test): opening hours, 30-minute grid, last start 30 minutes before
//    closing, minimum notice, 14 days ahead.
// 2. Then we remove times that overlap a confirmed booking in the database.
//
// This list is only for showing choices. The real guarantee against double
// booking is the database's EXCLUDE constraint (migration 0001): if two
// people pick the same time at the same moment, exactly one booking succeeds.
import "server-only";
import { CLINIC, type Service } from "@/lib/clinic";
import type { Db } from "@/lib/db";
import { addDays, addMinutes, dayLabel, localDate, timeLabel, weekday, zonedToUtc } from "@/lib/time";

export type Slot = { startsAt: string; endsAt: string; label: string };
export type Day = { date: string; label: string; slots: Slot[] };

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** Every time the clinic's rules allow for this service, from `now` onwards. */
export function candidateDays(service: Service, now: Date, rules = CLINIC): Day[] {
  const today = localDate(now, rules.timeZone);
  const earliest = now.getTime() + rules.minNoticeMinutes * 60_000;
  const days: Day[] = [];

  for (let i = 0; i <= rules.bookingHorizonDays; i++) {
    const date = addDays(today, i);
    const hours = rules.hours[weekday(date)];
    if (!hours) continue;
    const [open, close] = hours;
    const lastStart = Math.min(toMinutes(close) - rules.lastStartBeforeCloseMinutes, toMinutes(close) - service.minutes);

    const slots: Slot[] = [];
    for (let start = toMinutes(open); start <= lastStart; start += rules.slotStepMinutes) {
      const time = addMinutes("00:00", start);
      const startsAt = zonedToUtc(date, time, rules.timeZone);
      if (startsAt.getTime() < earliest) continue;
      const endsAt = new Date(startsAt.getTime() + service.minutes * 60_000);
      slots.push({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), label: timeLabel(startsAt, rules.timeZone) });
    }
    if (slots.length) days.push({ date, label: dayLabel(date), slots });
  }
  return days;
}

/** Candidate times minus those that overlap a confirmed booking. */
export async function availableDays(db: Db, service: Service, now = new Date()): Promise<Day[]> {
  const days = candidateDays(service, now);
  if (!days.length) return [];
  const from = days[0].slots[0].startsAt;
  const to = days.at(-1)!.slots.at(-1)!.endsAt;
  const booked = await db.query<{ starts_at: Date | string; ends_at: Date | string }>(
    `SELECT starts_at, ends_at FROM bookings
      WHERE status = 'confirmed' AND ends_at > $1 AND starts_at < $2`,
    [from, to],
  );
  const busy = booked.map((b) => [new Date(b.starts_at).getTime(), new Date(b.ends_at).getTime()]);
  // Two time ranges overlap when each starts before the other ends.
  const isFree = (slot: Slot) => {
    const start = Date.parse(slot.startsAt);
    const end = Date.parse(slot.endsAt);
    return !busy.some(([bStart, bEnd]) => start < bEnd && bStart < end);
  };
  return days.map((d) => ({ ...d, slots: d.slots.filter(isFree) })).filter((d) => d.slots.length);
}
