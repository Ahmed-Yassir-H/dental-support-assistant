// POST /api/auth/login {"email", "password"}
// -> {"next": "dashboard"} signed in, or {"next": "code"} when two-step is on.
import { cookies } from "next/headers";
import { errorResponse } from "@/lib/api-errors";
import { AuthError, passwordStep } from "@/lib/auth/login";
import { OWNER_COOKIE, ownerCookieOptions } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { clientIp } from "@/lib/security/rate-limit";
import { isSameOrigin } from "@/lib/security/same-origin";

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new AuthError("Requests from other websites are not allowed.", 403);
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; password?: unknown };
    const result = await passwordStep(getDb(), {
      email: typeof body.email === "string" ? body.email.slice(0, 200) : "",
      password: typeof body.password === "string" ? body.password.slice(0, 200) : "",
      ip: clientIp(request.headers),
    });
    (await cookies()).set(OWNER_COOKIE, result.token, ownerCookieOptions(result.expiresAt));
    return Response.json({ next: result.needsCode ? "code" : "dashboard" });
  } catch (error) {
    return errorResponse(error);
  }
}
