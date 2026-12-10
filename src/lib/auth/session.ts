// Owner login sessions, stored in the database.
//
// The browser gets a long random token in an HttpOnly cookie; the database
// stores only its SHA-256 hash. So:
// - someone who reads the database can't log in with what they find there;
// - signing out (or "sign out everywhere") deletes rows and takes effect at once.
// A session is "awaiting_mfa" between a correct password and a correct code:
// it proves the password step only and opens nothing.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/lib/db";

export { OWNER_COOKIE } from "./cookie-name";
export const SESSION_HOURS = 12;
export const PENDING_MFA_MINUTES = 10;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function ownerCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export async function createSession(db: Db, ownerId: string, { awaitingMfa }: { awaitingMfa: boolean }) {
  const token = randomBytes(32).toString("base64url");
  const minutes = awaitingMfa ? PENDING_MFA_MINUTES : SESSION_HOURS * 60;
  const expiresAt = new Date(Date.now() + minutes * 60_000);
  await db.query(
    "INSERT INTO sessions (token_hash, owner_id, awaiting_mfa, expires_at) VALUES ($1, $2, $3, $4)",
    [hashToken(token), ownerId, awaitingMfa, expiresAt.toISOString()],
  );
  // Now and then, tidy up expired sessions.
  if (Math.random() < 0.05) void db.query("DELETE FROM sessions WHERE expires_at < now()").catch(() => {});
  return { token, expiresAt };
}

export type SessionOwner = {
  tokenHash: string;
  ownerId: string;
  email: string;
  awaitingMfa: boolean;
  mfaEnabled: boolean;
};

export async function findSession(db: Db, token: string | undefined): Promise<SessionOwner | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db.query<{ token_hash: string; owner_id: string; email: string; awaiting_mfa: boolean; mfa_enabled: boolean }>(
    `SELECT s.token_hash, s.owner_id, o.email, s.awaiting_mfa, o.mfa_enabled
       FROM sessions s JOIN owners o ON o.id = s.owner_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return row
    ? { tokenHash: row.token_hash, ownerId: row.owner_id, email: row.email, awaitingMfa: row.awaiting_mfa, mfaEnabled: row.mfa_enabled }
    : null;
}

export const deleteSession = (db: Db, token: string) => db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);

/** After a security change: sign out every other browser. */
export const deleteOtherSessions = (db: Db, ownerId: string, keepTokenHash: string) =>
  db.query("DELETE FROM sessions WHERE owner_id = $1 AND token_hash <> $2", [ownerId, keepTokenHash]);
