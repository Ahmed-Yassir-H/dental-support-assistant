// GET /api/bookings/availability?service=check-up
// The free appointment times for a service over the next 14 days, grouped by
// day, with labels already in the clinic's time zone (so a visitor in another
// time zone still sees the clinic's times).
import { connection } from "next/server";
import { availableDays } from "@/lib/bookings/availability";
import { BookingError } from "@/lib/bookings/service";
import { errorResponse } from "@/lib/api-errors";
import { CLINIC, findService } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";

export async function GET(request: Request) {
  // Runs per request, never at build time. Must come before the try/catch:
  // Next.js signals "not at build time" with an error that must not be caught.
  await connection();
  try {
    const db = getDb();
    const limited = await rateLimit(db, `availability:${clientIp(request.headers)}`, 30, 60_000);
    if (!limited.ok) throw new BookingError("Too many requests. Try again in a minute.", 429);

    const service = findService(new URL(request.url).searchParams.get("service"));
    if (!service) throw new BookingError("Unknown service.", 400);

    const days = await availableDays(db, service);
    return Response.json(
      { service, services: CLINIC.services, timeZone: CLINIC.timeZone, days },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
