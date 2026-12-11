import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { availableDays, candidateDays } from "@/lib/bookings/availability";
import { createBooking } from "@/lib/bookings/service";
import { CLINIC, findService } from "@/lib/clinic";
import type { Db } from "@/lib/db";
import { createTestDb } from "./helpers/test-db";

// A fixed "now": Monday 14 Dec 2026, 10:05 at the clinic in Kuala Lumpur (02:05 UTC; Malaysia is UTC+8 all year).
const NOW = new Date("2026-12-14T02:05:00Z");
const checkUp = findService("check-up")!;
const whitening = findService("Teeth whitening")!;

let pg: PGlite;
let db: Db;
beforeAll(async () => ({ pg, db } = await createTestDb()), 60_000);
afterAll(async () => pg?.close());

describe("candidateDays (the clinic's rules)", () => {
  const days = candidateDays(checkUp, NOW);

  it("starts after the 2-hour notice and never offers Sundays", () => {
    expect(days[0].date).toBe("2026-12-14");
    expect(days[0].slots[0].label).toBe("12:30 pm"); // 10:05 + 2h, rounded up to the grid
    expect(days.map((d) => d.date)).not.toContain("2026-12-20"); // a Sunday
  });

  it("follows weekday and Saturday hours, with the last start 30 minutes before closing", () => {
    const tuesday = days.find((d) => d.date === "2026-12-15")!;
    expect(tuesday.slots[0].label).toBe("9:00 am");
    expect(tuesday.slots.at(-1)!.label).toBe("5:30 pm");
    const saturday = days.find((d) => d.date === "2026-12-19")!;
    expect([saturday.slots[0].label, saturday.slots.at(-1)!.label]).toEqual(["9:00 am", "4:30 pm"]);
  });

  it("makes long treatments end before closing", () => {
    const saturday = candidateDays(whitening, NOW).find((d) => d.date === "2026-12-19")!;
    expect(saturday.slots.at(-1)!.label).toBe("3:30 pm"); // 90 minutes -> ends 17:00
  });

  it("stops after 14 days", () => {
    expect(days.at(-1)!.date <= "2026-12-28").toBe(true);
  });
});

describe("createBooking", () => {
  const book = (startsAt: string, extra: Record<string, unknown> = {}) =>
    createBooking(db, { serviceId: "check-up", startsAt, name: "Sam Lee", email: "sam@example.com", ...extra }, NOW);
  const tue9 = "2026-12-15T01:00:00.000Z"; // Tue 15 Dec 9:00 am clinic time

  it("books a free time and returns a reference and a friendly time", async () => {
    const result = await book(tue9);
    expect(result).toMatchObject({ service: "Check-up", when: "Tue 15 Dec at 9:00 am", startsAt: tue9 });
    expect(result.reference).toMatch(/^[0-9A-F]{8}$/);
  });

  it("refuses the same time twice, and stops offering it", async () => {
    await expect(book(tue9, { email: "other@example.com" })).rejects.toMatchObject({ status: 409 });
    const tuesday = (await availableDays(db, checkUp, NOW)).find((d) => d.date === "2026-12-15")!;
    expect(tuesday.slots.map((s) => s.label)).not.toContain("9:00 am");
    expect(tuesday.slots.map((s) => s.label)).toContain("9:30 am");
  });

  it("also blocks times that overlap a longer booking", async () => {
    await createBooking(db, { serviceId: "whitening", startsAt: "2026-12-16T02:00:00.000Z", name: "Kim", phone: "03-0000 0101" }, NOW); // Wed 10:00-11:30
    const wednesday = (await availableDays(db, checkUp, NOW)).find((d) => d.date === "2026-12-16")!;
    const labels = wednesday.slots.map((s) => s.label);
    expect(labels).not.toContain("10:30 am");
    expect(labels).toContain("11:30 am");
  });

  it("refuses times outside the rules: closed, off the grid, too soon, too far", async () => {
    for (const startsAt of [
      "2026-12-20T02:00:00.000Z", // Sunday
      "2026-12-15T01:10:00.000Z", // 9:10, not on the half-hour grid
      "2026-12-14T02:30:00.000Z", // in 25 minutes
      "2027-02-01T02:00:00.000Z", // weeks away
      "not a date",
    ]) {
      await expect(book(startsAt, { email: "rules@example.com" }), startsAt).rejects.toMatchObject({ status: expect.any(Number) });
    }
  });

  it("checks the customer's details", async () => {
    await expect(book(tue9, { name: "" })).rejects.toThrow(/name/);
    await expect(book(tue9, { email: undefined })).rejects.toThrow(/email address or a phone/);
    await expect(book(tue9, { email: "not-an-email" })).rejects.toThrow(/email/);
    await expect(createBooking(db, { serviceId: "tattoo", startsAt: tue9, name: "A", email: "a@b.co" }, NOW)).rejects.toThrow(/services/);
  });

  it("limits how many upcoming appointments one person can hold", async () => {
    const times = ["2026-12-17T01:00:00.000Z", "2026-12-17T02:00:00.000Z", "2026-12-17T03:00:00.000Z", "2026-12-17T04:00:00.000Z"];
    for (const t of times.slice(0, CLINIC.maxUpcomingPerContact)) await book(t, { email: "busy@example.com" });
    await expect(book(times[3], { email: "busy@example.com" })).rejects.toThrow(/already have 3 upcoming/);
  });

  it("adds the confirmation to the chat when the booking came from a conversation", async () => {
    const [{ id }] = await db.query<{ id: string }>("INSERT INTO conversations DEFAULT VALUES RETURNING id");
    const result = await book("2026-12-18T01:00:00.000Z", { email: "chat@example.com", conversationId: id });
    const [note] = await db.query<{ content: string; outcome: string }>(
      "SELECT content, outcome FROM messages WHERE conversation_id = $1",
      [id],
    );
    expect(note).toEqual({ outcome: "booking", content: `Booked: Check-up on Fri 18 Dec at 9:00 am. Your reference is ${result.reference}.` });
  });
});
