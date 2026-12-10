// Creates a booking. The chat model never books anything itself: it can only
// suggest opening the booking form. The customer picks a real free time, and
// this ordinary, validated code makes the booking.
import "server-only";
import { CLINIC, findService } from "@/lib/clinic";
import type { Db } from "@/lib/db";
import { dayLabel, localDate, timeLabel } from "@/lib/time";
import { candidateDays } from "./availability";

export class BookingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9 ()-]{6,20}$/;

export type BookingInput = {
  serviceId: string;
  startsAt: string;
  name: string;
  email?: string;
  phone?: string;
  /** The chat conversation it came from, so the confirmation shows up in the chat history. */
  conversationId?: string | null;
};

export type BookingResult = {
  id: string;
  reference: string;
  service: string;
  startsAt: string;
  endsAt: string;
  /** "Mon 14 Dec at 9:00 am" in the clinic's time zone. */
  when: string;
  confirmation: string;
};

/** A short code customers can quote: the first 8 characters of the booking id. */
export const referenceFor = (id: string) => id.slice(0, 8).toUpperCase();

export async function createBooking(db: Db, input: BookingInput, now = new Date()): Promise<BookingResult> {
  const service = findService(input.serviceId);
  if (!service) throw new BookingError("Choose one of the listed services.", 400);

  const name = input.name?.trim() ?? "";
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone?.trim() || null;
  if (!name || name.length > 100) throw new BookingError("Enter your name (up to 100 characters).", 400);
  if (!email && !phone) throw new BookingError("Leave an email address or a phone number so we can reach you.", 400);
  if (email && !EMAIL.test(email)) throw new BookingError("That email address doesn't look right.", 400);
  if (phone && !PHONE.test(phone)) throw new BookingError("That phone number doesn't look right.", 400);

  // The time must be one the clinic's rules allow right now: inside opening
  // hours, on the grid, with enough notice, within 14 days.
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) throw new BookingError("Pick a time from the list.", 400);
  const slot = candidateDays(service, now)
    .flatMap((d) => d.slots)
    .find((s) => s.startsAt === startsAt.toISOString());
  if (!slot) throw new BookingError("That time isn't available any more. Please pick another.", 409);

  const [{ upcoming }] = await db.query<{ upcoming: number }>(
    `SELECT count(*)::int AS upcoming FROM bookings
      WHERE status = 'confirmed' AND starts_at > now()
        AND (customer_email = $1 OR customer_phone = $2)`,
    [email, phone],
  );
  if (upcoming >= CLINIC.maxUpcomingPerContact) {
    throw new BookingError(`You already have ${upcoming} upcoming appointments. Contact us to book more.`, 409);
  }

  const when = `${dayLabel(localDate(startsAt, CLINIC.timeZone))} at ${timeLabel(startsAt, CLINIC.timeZone)}`;
  const conversationId = input.conversationId ?? null;

  // Booking + confirmation message in the chat + "last active", in ONE
  // statement. If the time was taken a moment ago, the database's no-overlap
  // rule rejects the INSERT and nothing at all is saved.
  let row: { id: string };
  try {
    [row] = await db.query<{ id: string }>(
      `WITH booking AS (
         INSERT INTO bookings (conversation_id, customer_name, customer_email, customer_phone, service, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id
       ), note AS (
         INSERT INTO messages (conversation_id, role, content, outcome)
         SELECT $1, 'assistant',
                'Booked: ' || $5 || ' on ' || $8 || '. Your reference is ' || upper(left((SELECT id FROM booking)::text, 8)) || '.',
                'booking'
          WHERE $1::uuid IS NOT NULL
       ), touched AS (
         UPDATE conversations SET last_message_at = now() WHERE id = $1::uuid
       )
       SELECT id FROM booking`,
      [conversationId, name, email, phone, service.name, slot.startsAt, slot.endsAt, when],
    );
  } catch (error) {
    if (/bookings_no_overlap|exclusion constraint/i.test((error as Error).message)) {
      throw new BookingError("Sorry, someone just booked that time. Please pick another.", 409);
    }
    throw error;
  }

  const reference = referenceFor(row.id);
  return {
    id: row.id,
    reference,
    service: service.name,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    when,
    confirmation: `Booked: ${service.name} on ${when}. Your reference is ${reference}.`,
  };
}
