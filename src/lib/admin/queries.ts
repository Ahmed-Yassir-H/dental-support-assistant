// Everything the owner dashboard reads and changes. Plain SQL, one function
// per screen, all taking a Db so tests can run them on PGlite.
import "server-only";
import type { Db } from "@/lib/db";

export class AdminError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AdminError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const checkId = (id: string) => {
  if (!UUID.test(id)) throw new AdminError("Not found.", 404);
};

export async function overview(db: Db) {
  const [counts] = await db.query<{
    documents: number;
    open_tickets: number;
    upcoming_bookings: number;
    conversations_7d: number;
    unanswered: number;
    answered_7d: number;
    replies_7d: number;
  }>(
    `SELECT
       (SELECT count(*) FROM documents)::int AS documents,
       (SELECT count(*) FROM tickets WHERE status = 'open')::int AS open_tickets,
       (SELECT count(*) FROM bookings WHERE status = 'confirmed' AND starts_at > now())::int AS upcoming_bookings,
       (SELECT count(*) FROM conversations WHERE started_at > now() - interval '7 days')::int AS conversations_7d,
       (SELECT count(*) FROM unanswered_questions)::int AS unanswered,
       (SELECT count(*) FROM messages WHERE outcome = 'answered' AND created_at > now() - interval '7 days')::int AS answered_7d,
       (SELECT count(*) FROM messages WHERE outcome IN ('answered', 'not_confident') AND created_at > now() - interval '7 days')::int AS replies_7d`,
  );
  return counts;
}

export type ConversationRow = {
  id: string;
  started_at: Date | string;
  last_message_at: Date | string;
  first_question: string | null;
  messages: number;
  open_tickets: number;
  bookings: number;
};

export function listConversations(db: Db) {
  return db.query<ConversationRow>(
    `SELECT c.id, c.started_at, c.last_message_at,
            (SELECT content FROM messages WHERE conversation_id = c.id AND role = 'customer' ORDER BY id LIMIT 1) AS first_question,
            (SELECT count(*) FROM messages WHERE conversation_id = c.id)::int AS messages,
            (SELECT count(*) FROM tickets t JOIN messages m ON m.id = t.message_id
              WHERE m.conversation_id = c.id AND t.status = 'open')::int AS open_tickets,
            (SELECT count(*) FROM bookings b WHERE b.conversation_id = c.id AND b.status = 'confirmed')::int AS bookings
       FROM conversations c
      WHERE EXISTS (SELECT 1 FROM messages WHERE conversation_id = c.id)
      ORDER BY c.last_message_at DESC
      LIMIT 100`,
  );
}

export async function getConversation(db: Db, id: string) {
  checkId(id);
  const [conversation] = await db.query<{ id: string; started_at: Date | string }>(
    "SELECT id, started_at FROM conversations WHERE id = $1",
    [id],
  );
  if (!conversation) throw new AdminError("Conversation not found.", 404);
  return conversation;
}

export type TicketRow = {
  id: string;
  question: string;
  reason: "not_confident" | "requested_human";
  status: "open" | "resolved";
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  owner_note: string | null;
  created_at: Date | string;
  resolved_at: Date | string | null;
  conversation_id: string;
};

export function listTickets(db: Db) {
  return db.query<TicketRow>(
    `SELECT t.id, m.content AS question, t.reason, t.status, t.contact_name, t.contact_email, t.contact_phone,
            t.owner_note, t.created_at, t.resolved_at, m.conversation_id
       FROM tickets t JOIN messages m ON m.id = t.message_id
      ORDER BY (t.status = 'open') DESC, t.created_at DESC
      LIMIT 200`,
  );
}

export async function resolveTicket(db: Db, id: string, note: string | undefined) {
  checkId(id);
  const cleanNote = note?.trim().slice(0, 2000) || null;
  const updated = await db.query(
    `UPDATE tickets SET status = 'resolved', resolved_at = now(), owner_note = coalesce($2, owner_note)
      WHERE id = $1 AND status = 'open' RETURNING id`,
    [id, cleanNote],
  );
  if (!updated.length) throw new AdminError("That ticket is already resolved or doesn't exist.", 409);
}

export type BookingRow = {
  id: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  service: string;
  starts_at: Date | string;
  ends_at: Date | string;
  status: "confirmed" | "cancelled";
  created_at: Date | string;
  conversation_id: string | null;
};

export function listBookings(db: Db) {
  return db.query<BookingRow>(
    `SELECT id, customer_name, customer_email, customer_phone, service, starts_at, ends_at, status, created_at, conversation_id
       FROM bookings
      WHERE starts_at > now() - interval '30 days'
      ORDER BY (starts_at > now() AND status = 'confirmed') DESC, starts_at
      LIMIT 200`,
  );
}

/** Cancels an upcoming booking; the time becomes free again at once. */
export async function cancelBooking(db: Db, id: string) {
  checkId(id);
  const updated = await db.query(
    `UPDATE bookings SET status = 'cancelled', cancelled_at = now()
      WHERE id = $1 AND status = 'confirmed' AND starts_at > now() RETURNING id`,
    [id],
  );
  if (!updated.length) throw new AdminError("Only upcoming, confirmed bookings can be cancelled.", 409);
}

export type UnansweredRow = { question: string; times_asked: number; open_tickets: number; last_asked_at: Date | string };

export function listUnanswered(db: Db) {
  return db.query<UnansweredRow>(
    `SELECT question, times_asked::int, open_tickets::int, last_asked_at
       FROM unanswered_questions ORDER BY times_asked DESC, last_asked_at DESC LIMIT 200`,
  );
}
