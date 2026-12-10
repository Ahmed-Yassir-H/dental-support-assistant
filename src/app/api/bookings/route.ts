// POST /api/bookings
//   {"serviceId", "startsAt", "name", "email"?, "phone"?, "turnstileToken"?}
// Books an appointment. Protected by: same-site check, rate limit, Turnstile
// (when configured), strict validation, and the database's no-overlap rule.
import { cookies } from "next/headers";
import { errorResponse } from "@/lib/api-errors";
import { BookingError, createBooking } from "@/lib/bookings/service";
import { CONVERSATION_COOKIE } from "@/lib/chat/cookie";
import { findConversation } from "@/lib/chat/service";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";
import { isSameOrigin } from "@/lib/security/same-origin";
import { turnstileProblem, verifyTurnstile } from "@/lib/security/turnstile";

const LIMITS = [
  { name: "booking-minute", limit: 5, windowMs: 60_000 },
  { name: "booking-day", limit: 20, windowMs: 24 * 60 * 60_000 },
];

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new BookingError("Requests from other websites are not allowed.", 403);
    const db = getDb();
    const ip = clientIp(request.headers);
    for (const { name, limit, windowMs } of LIMITS) {
      const result = await rateLimit(db, `${name}:${ip}`, limit, windowMs);
      if (!result.ok) throw new BookingError(`Too many booking attempts. Try again in ${result.retryAfterSeconds} seconds.`, 429);
    }

    if (Number(request.headers.get("content-length")) > 4096) throw new BookingError("Request too large.", 413);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) throw new BookingError("Send the booking details as JSON.", 400);

    const check = await verifyTurnstile(body.turnstileToken, "booking", ip);
    if (!check.ok) {
      const problem = turnstileProblem(check.reason);
      return Response.json({ error: problem.message, turnstile: check.reason }, { status: problem.status });
    }

    const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : undefined);
    const conversationId = await findConversation(db, (await cookies()).get(CONVERSATION_COOKIE)?.value);
    const booking = await createBooking(db, {
      serviceId: text(body.serviceId) ?? "",
      startsAt: text(body.startsAt) ?? "",
      name: text(body.name) ?? "",
      email: text(body.email),
      phone: text(body.phone),
      conversationId,
    });
    return Response.json({ booking }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
