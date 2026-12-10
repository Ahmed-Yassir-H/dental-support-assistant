// The app's connection to PostgreSQL (Neon).
//
// We use Neon's serverless driver: each query is one HTTPS request, so there is
// no connection to open, keep alive or run out of. That suits Vercel, where the
// server code starts and stops often.
//
// Always write queries as a tagged template:
//   const rows = await getSql()`SELECT * FROM documents WHERE id = ${id}`;
// The ${id} is NOT pasted into the SQL text. The driver sends it separately as
// a parameter, so a value like "1; DROP TABLE documents" is just a string.
// That is what makes this safe from SQL injection.
import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { EnvError, getEnv } from "@/lib/env";

let cached: { url: string; sql: NeonQueryFunction<false, false> } | undefined;

export function getSql() {
  const url = getEnv().databaseUrl;
  if (!url) throw new EnvError(["DATABASE_URL is not set"]);
  // Reuse one query function per connection string.
  if (cached?.url !== url) cached = { url, sql: neon(url) };
  return cached.sql;
}

/**
 * The small set of database operations the app's features use. Feature code
 * takes a `Db` as a parameter instead of importing the Neon driver directly,
 * so tests can pass in a real Postgres running inside the test process
 * (PGlite) and check actual rows, with no network or account needed.
 */
export type Query = { text: string; params?: unknown[] };
export interface Db {
  /** Runs one parameterized query ($1, $2...) and returns its rows. */
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs several queries as one transaction: all succeed, or none are applied. */
  transaction(queries: Query[]): Promise<void>;
}

export function getDb(): Db {
  const sql = getSql();
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[],
    transaction: async (queries) => {
      // Neon sends the whole list in one request and runs it in one transaction.
      await sql.transaction(queries.map((q) => sql.query(q.text, q.params ?? [])));
    },
  };
}

/** Host and database name only, for log messages. Never the user or password. */
export function describeDatabase(url: string) {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname}${pathname}`;
  } catch {
    return "(unreadable DATABASE_URL)";
  }
}
