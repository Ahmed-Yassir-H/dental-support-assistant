// Decides who may use the owner area. Every owner page and owner API calls
// one of these (the "Data Access Layer" pattern from the Next.js docs), so the
// rule lives in one place. src/proxy.ts only does a quick cookie check to
// redirect early; it is never the real check.
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { isSameOrigin } from "@/lib/security/same-origin";
import { findSession, OWNER_COOKIE } from "./session";

export class AccessDenied extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
    this.name = "AccessDenied";
  }
}

export type Owner = { id: string; email: string; mfaEnabled: boolean; tokenHash: string; token: string };

/**
 * The signed-in owner, or null. Checked against the database on every
 * request, so signing out or deleting a session works immediately.
 * cache(): several components on one page share a single lookup.
 */
export const getCurrentOwner = cache(async (): Promise<Owner | null> => {
  const token = (await cookies()).get(OWNER_COOKIE)?.value;
  const session = await findSession(getDb(), token);
  if (!session || session.awaitingMfa || !token) return null;
  return { id: session.ownerId, email: session.email, mfaEnabled: session.mfaEnabled, tokenHash: session.tokenHash, token };
});

/** For owner pages: the owner, or a redirect to the login page. */
export async function requireOwnerPage() {
  const owner = await getCurrentOwner();
  if (!owner) redirect("/admin/login");
  return owner;
}

/** For owner APIs: same site, signed in, past the two-step check. */
export async function requireOwnerApi(request: Request) {
  if (!isSameOrigin(request)) throw new AccessDenied("Requests from other websites are not allowed.", 403);
  const owner = await getCurrentOwner();
  if (!owner) throw new AccessDenied("Please sign in.", 401);
  return owner;
}
