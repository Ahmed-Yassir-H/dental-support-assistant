// The owner login steps and two-step setup, as plain functions that take a
// Db, so tests can run them against a real Postgres. The API routes are thin
// wrappers that read the request and set the cookie.
//
// Step 1, password: correct + no two-step -> full session.
//                   correct + two-step on -> a short "awaiting code" session.
// Step 2, code: a valid authenticator or recovery code turns the waiting
// session into a full one (with a NEW token, so a token seen before the code
// step can't be reused).
import "server-only";
import QRCode from "qrcode";
import type { Db } from "@/lib/db";
import { checkLoginBackoff, clearLoginFailures, rateLimit, recordLoginFailure } from "@/lib/security/rate-limit";
import {
  decryptSecret,
  encryptSecret,
  hashRecoveryCode,
  isRecoveryCodeShape,
  matchCode,
  mfaAvailable,
  newRecoveryCodes,
  newSecret,
  otpauthUri,
  toBase32,
} from "./mfa";
import { hashPassword, needsRehash, timingDummyHash, verifyPassword } from "./password";
import { createSession, deleteOtherSessions, findSession, hashToken } from "./session";

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

type OwnerRow = {
  id: string;
  email: string;
  password_hash: string;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  mfa_last_step: number | string | null;
  mfa_recovery_hashes: string[];
};

const WRONG_LOGIN = "Email or password is incorrect.";
const WRONG_CODE = "That code didn't work. Check your authenticator app and try again.";

export async function passwordStep(db: Db, input: { email: string; password: string; ip: string }) {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.password) throw new AuthError(WRONG_LOGIN, 401);

  const perIp = await rateLimit(db, `login-ip:${input.ip}`, 20, 15 * 60_000);
  if (!perIp.ok) throw new AuthError("Too many sign-in attempts. Try again later.", 429, perIp.retryAfterSeconds);
  const backoff = await checkLoginBackoff(db, email);
  if (!backoff.ok) {
    throw new AuthError(`Too many wrong attempts. Wait ${backoff.retryAfterSeconds} seconds and try again.`, 429, backoff.retryAfterSeconds);
  }

  const [owner] = await db.query<OwnerRow>("SELECT * FROM owners WHERE email = $1", [email]);
  // Same work and same message whether or not the email exists.
  const valid = await verifyPassword(input.password, owner?.password_hash ?? (await timingDummyHash()));
  if (!owner || !valid) {
    await recordLoginFailure(db, email);
    throw new AuthError(WRONG_LOGIN, 401);
  }
  await clearLoginFailures(db, email);
  if (needsRehash(owner.password_hash)) {
    await db.query("UPDATE owners SET password_hash = $2 WHERE id = $1", [owner.id, await hashPassword(input.password)]);
  }

  const session = await createSession(db, owner.id, { awaitingMfa: owner.mfa_enabled });
  return { ...session, needsCode: owner.mfa_enabled };
}

export async function codeStep(db: Db, input: { pendingToken: string | undefined; code: string }) {
  const pending = await findSession(db, input.pendingToken);
  if (!pending?.awaitingMfa) throw new AuthError("Your sign-in expired. Enter your email and password again.", 401);

  const limited = await rateLimit(db, `mfa:${pending.ownerId}`, 5, 5 * 60_000);
  if (!limited.ok) throw new AuthError("Too many codes tried. Wait a few minutes and sign in again.", 429, limited.retryAfterSeconds);

  const [owner] = await db.query<OwnerRow>("SELECT * FROM owners WHERE id = $1", [pending.ownerId]);
  if (!owner || !(await consumeCode(db, owner, input.code))) throw new AuthError(WRONG_CODE, 401);

  await db.query("DELETE FROM sessions WHERE token_hash = $1", [pending.tokenHash]);
  return createSession(db, owner.id, { awaitingMfa: false });
}

/**
 * Checks an authenticator code (and records its time step, so it can't be
 * used again) or a recovery code (and removes it). Both updates are single
 * conditional statements, so two simultaneous requests can't use one code twice.
 */
async function consumeCode(db: Db, owner: OwnerRow, code: string) {
  if (isRecoveryCodeShape(code)) {
    const used = await db.query(
      `UPDATE owners SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, $2)
        WHERE id = $1 AND $2 = ANY(mfa_recovery_hashes) RETURNING id`,
      [owner.id, hashRecoveryCode(code)],
    );
    return used.length > 0;
  }
  if (!owner.mfa_secret_enc) return false;
  const lastStep = owner.mfa_last_step === null ? null : Number(owner.mfa_last_step);
  const step = matchCode(decryptSecret(owner.mfa_secret_enc), code, lastStep);
  if (step === null) return false;
  const saved = await db.query(
    "UPDATE owners SET mfa_last_step = $2 WHERE id = $1 AND (mfa_last_step IS NULL OR mfa_last_step < $2) RETURNING id",
    [owner.id, step],
  );
  return saved.length > 0;
}

// ─── Turning two-step login on and off (owner already signed in) ──────────

/** Creates a new secret (not active yet) and returns its QR code, drawn on our server. */
export async function startMfaSetup(db: Db, ownerId: string) {
  if (!mfaAvailable()) throw new AuthError("Two-step login needs MFA_ENCRYPTION_KEY to be set on the server.", 503);
  const [owner] = await db.query<OwnerRow>("SELECT * FROM owners WHERE id = $1", [ownerId]);
  if (!owner) throw new AuthError("Not signed in.", 401);
  if (owner.mfa_enabled) throw new AuthError("Two-step login is already on.", 409);

  const secret = newSecret();
  await db.query("UPDATE owners SET mfa_secret_enc = $2, mfa_last_step = NULL WHERE id = $1", [ownerId, encryptSecret(secret)]);
  const uri = otpauthUri(secret, owner.email);
  // The QR code is made here, never by a third-party website that would see the secret.
  return { qrDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 220 }), manualKey: toBase32(secret) };
}

/** Turns two-step login on once the owner proves their app works, and returns recovery codes (shown once). */
export async function confirmMfaSetup(db: Db, input: { ownerId: string; code: string; currentToken: string }) {
  const [owner] = await db.query<OwnerRow>("SELECT * FROM owners WHERE id = $1", [input.ownerId]);
  if (!owner?.mfa_secret_enc || owner.mfa_enabled) throw new AuthError("Start the setup again.", 409);
  const step = matchCode(decryptSecret(owner.mfa_secret_enc), input.code, null);
  if (step === null) throw new AuthError(WRONG_CODE, 400);

  const recoveryCodes = newRecoveryCodes();
  await db.query(
    "UPDATE owners SET mfa_enabled = true, mfa_last_step = $2, mfa_recovery_hashes = $3 WHERE id = $1",
    [owner.id, step, recoveryCodes.map(hashRecoveryCode)],
  );
  // Pattern rule: after any two-step change, sign out every other browser.
  await deleteOtherSessions(db, owner.id, hashToken(input.currentToken));
  return { recoveryCodes };
}

export async function disableMfa(db: Db, input: { ownerId: string; code: string; currentToken: string }) {
  const [owner] = await db.query<OwnerRow>("SELECT * FROM owners WHERE id = $1", [input.ownerId]);
  if (!owner?.mfa_enabled) throw new AuthError("Two-step login is already off.", 409);
  if (!(await consumeCode(db, owner, input.code))) throw new AuthError(WRONG_CODE, 400);
  await db.query(
    "UPDATE owners SET mfa_enabled = false, mfa_secret_enc = NULL, mfa_last_step = NULL, mfa_recovery_hashes = '{}' WHERE id = $1",
    [owner.id],
  );
  await deleteOtherSessions(db, owner.id, hashToken(input.currentToken));
}
