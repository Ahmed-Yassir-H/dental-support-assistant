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

/** Host and database name only, for log messages. Never the user or password. */
export function describeDatabase(url: string) {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname}${pathname}`;
  } catch {
    return "(unreadable DATABASE_URL)";
  }
}
