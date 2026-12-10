import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelBooking, listBookings, listConversations, listTickets, listUnanswered, overview, resolveTicket } from "@/lib/admin/queries";
import type { Db } from "@/lib/db";
import { createTestDb } from "./helpers/test-db";

let pg: PGlite;
let db: Db;
let ticketId: string;
let bookingId: string;

beforeAll(async () => {
  ({ pg, db } = await createTestDb());
  const [c] = await db.query<{ id: string }>("INSERT INTO conversations DEFAULT VALUES RETURNING id");
  const [m] = await db.query<{ id: number }>("INSERT INTO messages (conversation_id, role, content) VALUES ($1, 'customer', 'Do you do implants?') RETURNING id", [c.id]);
  await db.query("INSERT INTO messages (conversation_id, role, content, outcome) VALUES ($1, 'assistant', 'Not sure', 'not_confident')", [c.id]);
  [{ id: ticketId }] = await db.query<{ id: string }>("INSERT INTO tickets (message_id, contact_email) VALUES ($1, 'pat@example.com') RETURNING id", [m.id]);
  [{ id: bookingId }] = await db.query<{ id: string }>(
    `INSERT INTO bookings (customer_name, customer_email, service, starts_at, ends_at)
     VALUES ('Pat', 'pat@example.com', 'Check-up', now() + interval '2 days', now() + interval '2 days 30 minutes') RETURNING id`,
  );
}, 60_000);
afterAll(async () => pg?.close());

describe("dashboard data", () => {
  it("counts what needs attention", async () => {
    expect(await overview(db)).toMatchObject({ open_tickets: 1, upcoming_bookings: 1, unanswered: 1, conversations_7d: 1 });
    expect((await listConversations(db))[0]).toMatchObject({ first_question: "Do you do implants?", messages: 2, open_tickets: 1 });
    expect((await listUnanswered(db))[0]).toMatchObject({ question: "Do you do implants?", times_asked: 1, open_tickets: 1 });
  });

  it("resolves a ticket once, keeping the note", async () => {
    await resolveTicket(db, ticketId, "  Called back: we refer implants to a specialist. ");
    const [ticket] = await listTickets(db);
    expect(ticket).toMatchObject({ status: "resolved", owner_note: "Called back: we refer implants to a specialist." });
    await expect(resolveTicket(db, ticketId, undefined)).rejects.toMatchObject({ status: 409 });
    await expect(resolveTicket(db, "not-an-id", undefined)).rejects.toMatchObject({ status: 404 });
    expect((await listUnanswered(db))[0].open_tickets).toBe(0);
  });

  it("cancels an upcoming booking, which frees the time for someone else", async () => {
    await cancelBooking(db, bookingId);
    expect((await listBookings(db))[0].status).toBe("cancelled");
    await expect(cancelBooking(db, bookingId)).rejects.toMatchObject({ status: 409 });
    // The no-overlap rule ignores cancelled bookings, so the same time can be booked again.
    await expect(
      db.query(
        `INSERT INTO bookings (customer_name, customer_phone, service, starts_at, ends_at)
         SELECT 'Sam', '+1 555 0102', 'Check-up', starts_at, ends_at FROM bookings WHERE id = $1`,
        [bookingId],
      ),
    ).resolves.toBeDefined();
  });
});
