// POST /api/auth/logout: deletes this browser's session (in the database, so
// the old cookie is useless even if someone copied it) and clears the cookie.
import { cookies } from "next/headers";
import { errorResponse } from "@/lib/api-errors";
import { AuthError } from "@/lib/auth/login";
import { deleteSession, OWNER_COOKIE } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin } from "@/lib/security/same-origin";

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) throw new AuthError("Requests from other websites are not allowed.", 403);
    const cookieStore = await cookies();
    const token = cookieStore.get(OWNER_COOKIE)?.value;
    if (token) await deleteSession(getDb(), token);
    cookieStore.delete(OWNER_COOKIE);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
