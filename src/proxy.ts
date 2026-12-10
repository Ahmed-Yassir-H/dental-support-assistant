// Runs before /admin pages render (Next.js 16 renamed "middleware" to "proxy").
// An OPTIMISTIC check only: no session cookie at all -> go to the login page
// straight away, instead of rendering a page that would redirect anyway.
// It does NOT decide who is allowed in: a cookie can be expired or fake, so
// every owner page and API checks the session in the database
// (src/lib/auth/owner-guard.ts).
import { NextResponse, type NextRequest } from "next/server";
import { OWNER_COOKIE } from "@/lib/auth/cookie-name";

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/admin/login")) return NextResponse.next();
  if (request.cookies.has(OWNER_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL("/admin/login", request.url));
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
