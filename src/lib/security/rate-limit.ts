// Limits how often one visitor can use an endpoint, e.g. the chat.
// Adapted from the "Durable rate limit" pattern (originally Supabase):
//
// - Counts live in the shared `rate_limits` table, so the limit holds across
//   every server instance and survives deploys. (Counters in memory would
//   reset whenever Vercel starts a new instance.)
// - One atomic SQL statement does "add 1, or start a new window if the old one
//   expired", so two requests at the same moment can't both slip through.
//   Plain Postgres needs no stored function for this: INSERT ... ON CONFLICT.
// - Keys are HMAC hashes ("chat-ip:3f9a..."): no raw IP addresses are stored.
// - If the database is slow or down, we fall back to counting in memory:
//   protection gets weaker for a while, but customers aren't locked out.
import "server-only";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db";
import { EnvError, getEnv } from "@/lib/env";

export type RateLimitResult = { ok: boolean; retryAfterSeconds: number };
type Counter = { hits: number; resetAt: number };

const DB_TIMEOUT_MS = 3000;
const MAX_MEMORY_KEYS = 10_000;
const memory = new Map<string, Counter>();

/** The HMAC secret. Development may use a fixed one; production must set AUTH_SECRET. */
function secret() {
  const configured = getEnv().authSecret;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") throw new EnvError(["AUTH_SECRET is not set"]);
  return "development-only-rate-limit-secret";
}

/** "chat-ip:1.2.3.4" -> "chat-ip:<hash>". The prefix stays readable for debugging. */
export function storageKey(key: string, hmacSecret: string) {
  const split = key.indexOf(":");
  const name = split < 0 ? key : key.slice(0, split);
  const value = split < 0 ? "" : key.slice(split + 1);
  const digest = createHmac("sha256", hmacSecret).update(`rate-limit:${value}`).digest("base64url");
  return `${name}:${digest.slice(0, 32)}`;
}

function memoryHit(key: string, windowMs: number): Counter {
  const now = Date.now();
  if (memory.size > MAX_MEMORY_KEYS) {
    for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
    if (memory.size > MAX_MEMORY_KEYS) memory.clear();
  }
  const current = memory.get(key);
  const next = !current || current.resetAt <= now ? { hits: 1, resetAt: now + windowMs } : { ...current, hits: current.hits + 1 };
  memory.set(key, next);
  return next;
}

let warned = false;
function warnOnce(error: unknown) {
  if (warned) return;
  warned = true;
  console.warn("Rate limits are using server memory because the database didn't respond:", (error as Error)?.message);
}

function timeout<T>(promise: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

async function hit(db: Db, key: string, windowMs: number): Promise<Counter> {
  const stored = storageKey(key, secret());
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  try {
    const [row] = await timeout(
      db.query<{ hits: number; reset_at: Date | string }>(
        `INSERT INTO rate_limits AS r (key, hits, reset_at, updated_at)
         VALUES ($1, 1, now() + make_interval(secs => $2), now())
         ON CONFLICT (key) DO UPDATE SET
           hits       = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.hits + 1 END,
           reset_at   = CASE WHEN r.reset_at <= now() THEN now() + make_interval(secs => $2) ELSE r.reset_at END,
           updated_at = now()
         RETURNING hits, reset_at`,
        [stored, windowSeconds],
      ),
      DB_TIMEOUT_MS,
    );
    // Now and then, delete counters that expired more than a day ago.
    if (Math.random() < 0.02) {
      void db.query("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'").catch(() => {});
    }
    return { hits: Number(row.hits), resetAt: new Date(row.reset_at).getTime() };
  } catch (error) {
    if (error instanceof EnvError) throw error;
    warnOnce(error);
    return memoryHit(stored, windowMs);
  }
}

/** Counts one request against `limit` per `windowMs` for this key. */
export async function rateLimit(db: Db, key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const counter = await hit(db, key, windowMs);
  return counter.hits > limit
    ? { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((counter.resetAt - Date.now()) / 1000)) }
    : { ok: true, retryAfterSeconds: 0 };
}

/** Reads a counter without adding to it (null if none or expired). */
async function peek(db: Db, key: string): Promise<(Counter & { updatedAt: number }) | null> {
  try {
    const [row] = await timeout(
      db.query<{ hits: number; reset_at: Date | string; updated_at: Date | string }>(
        "SELECT hits, reset_at, updated_at FROM rate_limits WHERE key = $1 AND reset_at > now()",
        [storageKey(key, secret())],
      ),
      DB_TIMEOUT_MS,
    );
    return row ? { hits: Number(row.hits), resetAt: new Date(row.reset_at).getTime(), updatedAt: new Date(row.updated_at).getTime() } : null;
  } catch (error) {
    if (error instanceof EnvError) throw error;
    warnOnce(error);
    const entry = memory.get(storageKey(key, secret()));
    return entry && entry.resetAt > Date.now() ? { ...entry, updatedAt: Date.now() } : null;
  }
}

// Per-account login backoff, from the pattern: 5 free tries, then a wait that
// starts at 30 seconds and doubles each failure up to 15 minutes, remembered
// for 24 hours. Keyed by the email typed (even if no such account exists), so
// it reveals nothing. The per-IP limit stays too: backoff alone wouldn't stop
// one machine trying many different accounts.
export const loginWaitMs = (failures: number) => (failures < 5 ? 0 : Math.min(15 * 60_000, 30_000 * 2 ** (failures - 5)));
const failureKey = (email: string) => `login-fail:${email.trim().toLowerCase()}`;

export async function checkLoginBackoff(db: Db, email: string): Promise<RateLimitResult> {
  const counter = await peek(db, failureKey(email));
  const wait = counter ? counter.updatedAt + loginWaitMs(counter.hits) - Date.now() : 0;
  return wait > 0 ? { ok: false, retryAfterSeconds: Math.ceil(wait / 1000) } : { ok: true, retryAfterSeconds: 0 };
}
export const recordLoginFailure = (db: Db, email: string) => hit(db, failureKey(email), 24 * 60 * 60_000);
export async function clearLoginFailures(db: Db, email: string) {
  const stored = storageKey(failureKey(email), secret());
  memory.delete(stored);
  await db.query("DELETE FROM rate_limits WHERE key = $1", [stored]).catch(() => {});
}

/**
 * The visitor's IP address. On Vercel, x-forwarded-for is set by Vercel itself
 * (a client can't fake it). Behind another host, check how it sets this header.
 */
export function clientIp(headers: Headers) {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}
