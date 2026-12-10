import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { clientIp, rateLimit, storageKey } from "@/lib/security/rate-limit";
import { createTestDb } from "./helpers/test-db";

let pg: PGlite;
let db: Db;
beforeAll(async () => ({ pg, db } = await createTestDb()), 60_000);
afterAll(async () => pg?.close());

describe("rateLimit (durable, in the database)", () => {
  it("allows `limit` requests per window, then refuses with a wait time", async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit(db, "chat-minute:1.2.3.4", 3, 60_000));
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(results[3].retryAfterSeconds).toBeGreaterThan(50);
  });

  it("counts each visitor separately", async () => {
    expect((await rateLimit(db, "chat-minute:5.6.7.8", 3, 60_000)).ok).toBe(true);
  });

  it("starts a fresh window once the old one has expired", async () => {
    for (let i = 0; i < 3; i++) await rateLimit(db, "chat-minute:9.9.9.9", 2, 60_000);
    await db.query("UPDATE rate_limits SET reset_at = now() - interval '1 second'");
    expect((await rateLimit(db, "chat-minute:9.9.9.9", 2, 60_000)).ok).toBe(true);
  });

  it("stores hashed keys, never raw IP addresses", async () => {
    const keys = (await db.query<{ key: string }>("SELECT key FROM rate_limits")).map((r) => r.key);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).toMatch(/^chat-minute:[A-Za-z0-9_-]{32}$/);
      expect(key).not.toContain("1.2.3.4");
    }
    expect(storageKey("x:1.2.3.4", "secret-a")).not.toBe(storageKey("x:1.2.3.4", "secret-b"));
  });

  it("falls back to counting in memory if the database fails (fail open, not locked out)", async () => {
    const broken: Db = {
      query: async () => {
        throw new Error("connection refused");
      },
      transaction: async () => {},
    };
    const results = [];
    for (let i = 0; i < 3; i++) results.push((await rateLimit(broken, "chat-minute:7.7.7.7", 2, 60_000)).ok);
    expect(results).toEqual([true, true, false]);
  });
});

it("clientIp uses the first x-forwarded-for address", () => {
  expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }))).toBe("203.0.113.5");
  expect(clientIp(new Headers({ "x-real-ip": "203.0.113.9" }))).toBe("203.0.113.9");
  expect(clientIp(new Headers())).toBe("unknown");
});
