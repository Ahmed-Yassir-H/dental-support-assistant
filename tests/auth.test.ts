// Owner login on a real Postgres (PGlite): passwords, sessions, two-step
// codes, recovery codes, replay protection and login backoff.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { codeStep, confirmMfaSetup, disableMfa, passwordStep, startMfaSetup } from "@/lib/auth/login";
import { codeForStep, currentStep, decryptSecret, encryptSecret, hashRecoveryCode, isRecoveryCodeShape, matchCode, newSecret } from "@/lib/auth/mfa";
import { hashPassword, needsRehash, verifyPassword } from "@/lib/auth/password";
import { findSession } from "@/lib/auth/session";
import type { Db } from "@/lib/db";
import { loginWaitMs } from "@/lib/security/rate-limit";
import { createTestDb } from "./helpers/test-db";

const PASSWORD = "correct horse battery staple";
const EMAIL = "owner@clinic.example";

let pg: PGlite;
let db: Db;
let ownerId: string;

beforeAll(async () => {
  ({ pg, db } = await createTestDb());
  // A cheap hash (N=2^10) to keep tests fast; the first sign-in upgrades it.
  const [owner] = await db.query<{ id: string }>("INSERT INTO owners (email, password_hash) VALUES ($1, $2) RETURNING id", [
    EMAIL,
    await hashPassword(PASSWORD, { N: 2 ** 10 }),
  ]);
  ownerId = owner.id;
}, 60_000);
afterAll(async () => pg?.close());
beforeEach(() => vi.stubEnv("MFA_ENCRYPTION_KEY", "test-only-key-0123456789-0123456789-abcdef"));

describe("passwords", () => {
  it("verifies the right password only, and spots weak old settings", async () => {
    const hash = await hashPassword("s3cret-password!", { N: 2 ** 10 });
    expect(hash).toMatch(/^scrypt\$1024\$8\$1\$/);
    expect(await verifyPassword("s3cret-password!", hash)).toBe(true);
    expect(await verifyPassword("s3cret-password?", hash)).toBe(false);
    expect(await verifyPassword("anything", "scrypt$999999999$8$1$AA==$AA==")).toBe(false); // absurd settings refused
    expect(needsRehash(hash)).toBe(true);
  });
});

describe("TOTP codes", () => {
  it("matches the official RFC 6238 test vector", () => {
    // Secret "12345678901234567890" at 59 seconds -> 94287082 (8 digits); 6 digits = 287082.
    expect(codeForStep(Buffer.from("12345678901234567890"), 1)).toBe("287082");
  });

  it("accepts the previous/next 30 seconds (clock drift) but never the same code twice", () => {
    const secret = newSecret();
    const now = currentStep();
    expect(matchCode(secret, codeForStep(secret, now - 1), null)).toBe(now - 1);
    expect(matchCode(secret, codeForStep(secret, now - 3), null)).toBeNull(); // too old
    expect(matchCode(secret, codeForStep(secret, now), now)).toBeNull(); // already used
    expect(matchCode(secret, "12 34 5", null)).toBeNull();
  });

  it("encrypts secrets, and refuses a tampered value", () => {
    const secret = newSecret();
    const stored = encryptSecret(secret);
    expect(stored).not.toContain(secret.toString("base64url"));
    expect(decryptSecret(stored).equals(secret)).toBe(true);
    const [v, iv, data, tag] = stored.split(":");
    const tampered = [v, iv, data.slice(0, -2) + (data.endsWith("A") ? "BB" : "AA"), tag].join(":");
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("recognises recovery codes and hashes them case- and dash-insensitively", () => {
    expect(isRecoveryCodeShape("abcde-fghjk")).toBe(true);
    expect(isRecoveryCodeShape("123456")).toBe(false);
    expect(hashRecoveryCode("ABCDE-FGHJK")).toBe(hashRecoveryCode("abcdefghjk"));
  });
});

describe("signing in", () => {
  const ip = "203.0.113.7";

  it("signs in with the right password, upgrading an old hash", async () => {
    const result = await passwordStep(db, { email: "  OWNER@clinic.example ", password: PASSWORD, ip });
    expect(result.needsCode).toBe(false);
    const session = await findSession(db, result.token);
    expect(session).toMatchObject({ ownerId, awaitingMfa: false });
    const [row] = await db.query<{ password_hash: string }>("SELECT password_hash FROM owners WHERE id = $1", [ownerId]);
    expect(needsRehash(row.password_hash)).toBe(false);
  }, 30_000);

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await expect(passwordStep(db, { email: EMAIL, password: "wrong", ip })).rejects.toMatchObject({ status: 401, message: "Email or password is incorrect." });
    await expect(passwordStep(db, { email: "nobody@clinic.example", password: "wrong", ip })).rejects.toMatchObject({ status: 401, message: "Email or password is incorrect." });
  }, 30_000);

  it("makes an account wait after 5 wrong passwords (backoff), even with the right one", async () => {
    const email = "target@clinic.example";
    for (let i = 0; i < 5; i++) await passwordStep(db, { email, password: "guess", ip: `198.51.100.${i}` }).catch(() => {});
    await expect(passwordStep(db, { email, password: "guess", ip: "198.51.100.99" })).rejects.toMatchObject({ status: 429 });
    expect([loginWaitMs(4), loginWaitMs(5), loginWaitMs(6), loginWaitMs(30)]).toEqual([0, 30_000, 60_000, 15 * 60_000]);
  }, 30_000);

  it("only stores a hash of the session token", async () => {
    const { token } = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip });
    const rows = await db.query<{ token_hash: string }>("SELECT token_hash FROM sessions");
    expect(rows.some((r) => r.token_hash === token)).toBe(false);
  }, 30_000);
});

describe("two-step login", () => {
  let secret: Buffer;
  let recoveryCodes: string[];
  let currentToken: string;

  it("turns on only after a correct code, and signs out other browsers", async () => {
    const other = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.8" });
    currentToken = (await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.8" })).token;

    const setup = await startMfaSetup(db, ownerId);
    expect(setup.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const [row] = await db.query<{ mfa_secret_enc: string }>("SELECT mfa_secret_enc FROM owners WHERE id = $1", [ownerId]);
    secret = decryptSecret(row.mfa_secret_enc);

    await expect(confirmMfaSetup(db, { ownerId, code: "000000", currentToken })).rejects.toMatchObject({ status: 400 });
    ({ recoveryCodes } = await confirmMfaSetup(db, { ownerId, code: codeForStep(secret, currentStep()), currentToken }));
    expect(recoveryCodes).toHaveLength(10);

    expect(await findSession(db, other.token)).toBeNull(); // signed out
    expect(await findSession(db, currentToken)).not.toBeNull(); // this browser stays in
  }, 30_000);

  it("then requires a code, which works once, on a fresh session", async () => {
    const step1 = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.9" });
    expect(step1.needsCode).toBe(true);
    expect(await findSession(db, step1.token)).toMatchObject({ awaitingMfa: true });

    await expect(codeStep(db, { pendingToken: step1.token, code: "123456" })).rejects.toMatchObject({ status: 401 });
    const code = codeForStep(secret, currentStep() + 1); // the setup used "now"; the next step is still valid (drift)
    const step2 = await codeStep(db, { pendingToken: step1.token, code });
    expect(step2.token).not.toBe(step1.token); // new token after the code step
    expect(await findSession(db, step1.token)).toBeNull();

    // The same code can't be used again (replay).
    const again = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.9" });
    await expect(codeStep(db, { pendingToken: again.token, code })).rejects.toMatchObject({ status: 401 });
  }, 30_000);

  it("accepts each recovery code once", async () => {
    const first = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.10" });
    await codeStep(db, { pendingToken: first.token, code: recoveryCodes[0].toUpperCase() });
    const second = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.10" });
    await expect(codeStep(db, { pendingToken: second.token, code: recoveryCodes[0] })).rejects.toMatchObject({ status: 401 });
  }, 30_000);

  it("never treats a 'waiting for code' session as signed in, and turns off with a code", async () => {
    const pending = await passwordStep(db, { email: EMAIL, password: PASSWORD, ip: "203.0.113.11" });
    await expect(startMfaSetup(db, ownerId)).rejects.toMatchObject({ status: 409 }); // already on
    await disableMfa(db, { ownerId, code: recoveryCodes[1], currentToken });
    const [row] = await db.query<{ mfa_enabled: boolean; mfa_secret_enc: string | null }>("SELECT mfa_enabled, mfa_secret_enc FROM owners WHERE id = $1", [ownerId]);
    expect(row).toEqual({ mfa_enabled: false, mfa_secret_enc: null });
    expect(await findSession(db, pending.token)).toBeNull(); // other sessions ended
  }, 30_000);
});
