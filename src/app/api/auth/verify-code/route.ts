// POST /api/auth/verify-code {"code"}: the second login step. Accepts a 6-digit
// authenticator code or a one-time recovery code.
import { cookies } from "next/headers";
import { errorResponse } from "@/lib/api-errors";
import { AuthError, codeStep } from "@/lib/auth/login";
import { OWNER_COOKIE, ownerCookieOptions } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin } from "@/lib/security/same-origin";

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new AuthError("Requests from other websites are not allowed.", 403);
    const body = (await request.json().catch(() => ({}))) as { code?: unknown };
    const cookieStore = await cookies();
    const session = await codeStep(getDb(), {
      pendingToken: cookieStore.get(OWNER_COOKIE)?.value,
      code: typeof body.code === "string" ? body.code.slice(0, 40) : "",
    });
    cookieStore.set(OWNER_COOKIE, session.token, ownerCookieOptions(session.expiresAt));
    return Response.json({ next: "dashboard" });
  } catch (error) {
    return errorResponse(error);
  }
}
