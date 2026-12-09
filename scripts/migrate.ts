// npm run db:migrate   -> applies every new file in db/migrations, in order
// npm run db:status    -> shows applied and pending files, changes nothing
//
// How it works, in plain words:
// - A table called schema_migrations remembers which files already ran, plus a
//   fingerprint (checksum) of each one.
// - Each new file runs inside its own transaction: if any statement fails,
//   the whole file is undone and nothing is recorded, so you never end up with
//   half a migration applied.
// - If an applied file was edited later, the runner stops. Applied migrations
//   are history: to change the schema you add a new file.
import { loadEnvConfig } from "@next/env";
import { Pool, type PoolClient } from "@neondatabase/serverless";
import path from "node:path";
import { getEnv } from "../src/lib/env";
import { describeDatabase } from "../src/lib/db";
import { redactSecrets } from "../src/lib/redact";
import { lineAt, planMigrations, readMigrationDir, type MigrationFile } from "./lib/migration-plan";

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");
// Any fixed number. Two runs at once (say, two deploys) queue up on it
// instead of applying the same file twice.
const LOCK_ID = 4_206_001;

const CREATE_TRACKING_TABLE = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename   text PRIMARY KEY,
    checksum   text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`;

function stop(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

async function appliedMigrations(client: PoolClient) {
  const exists = await client.query("SELECT to_regclass('public.schema_migrations') AS t");
  if (!exists.rows[0].t) return [];
  const { rows } = await client.query<{ filename: string; checksum: string }>(
    "SELECT filename, checksum FROM schema_migrations ORDER BY filename",
  );
  return rows;
}

async function apply(client: PoolClient, file: MigrationFile) {
  await client.query("BEGIN");
  try {
    // Transaction-level lock: works through Neon's connection pooler, and is
    // released automatically at COMMIT or ROLLBACK.
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_ID]);
    // Another run may have applied this file while we waited for the lock.
    const done = await client.query("SELECT 1 FROM schema_migrations WHERE filename = $1", [file.filename]);
    if (done.rowCount) {
      await client.query("ROLLBACK");
      console.log(`  skipped ${file.filename} (applied by another run)`);
      return true;
    }
    await client.query(file.sql);
    await client.query("INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)", [
      file.filename,
      file.checksum,
    ]);
    await client.query("COMMIT");
    console.log(`  applied ${file.filename}`);
    return true;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    const e = error as { message?: string; position?: string; detail?: string; hint?: string };
    const line = lineAt(file.sql, e.position);
    console.error(`\n  FAILED ${file.filename}${line ? ` at line ${line}` : ""}: ${redactSecrets(e.message ?? String(error))}`);
    if (e.detail) console.error(`  detail: ${e.detail}`);
    if (e.hint) console.error(`  hint:   ${e.hint}`);
    console.error("  Nothing from this file was applied. Fix it and run again.\n");
    return false;
  }
}

async function main() {
  loadEnvConfig(process.cwd(), true);
  const statusOnly = process.argv.includes("--status");

  const url = getEnv().databaseUrl;
  if (!url) stop("DATABASE_URL is not set. Paste your Neon connection string into .env.local.");

  let files: MigrationFile[];
  try {
    files = readMigrationDir(MIGRATIONS_DIR);
  } catch (error) {
    stop((error as Error).message);
  }

  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    console.log(`\nDatabase: ${describeDatabase(url)}`);
    const applied = await appliedMigrations(client);
    const plan = planMigrations(files, applied);

    for (const m of applied) console.log(`  done     ${m.filename}`);
    for (const f of plan.pending) console.log(`  pending  ${f.filename}`);
    if (!files.length) console.log("  No migration files yet. Create db/migrations/0001_<description>.sql");

    if (plan.changed.length) {
      stop(
        `These files were edited after being applied: ${plan.changed.join(", ")}\n` +
          "Undo the edit, and put the change in a new migration file instead.",
      );
    }
    if (plan.outOfOrder.length) {
      stop(`Renumber ${plan.outOfOrder.join(", ")} so it comes after the last applied file.`);
    }
    if (plan.missing.length) console.warn(`  warning: applied but file missing: ${plan.missing.join(", ")}`);

    if (statusOnly || !plan.pending.length) {
      console.log(plan.pending.length ? "" : "\nUp to date.\n");
      return;
    }

    console.log("\nApplying:");
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_ID]);
    await client.query(CREATE_TRACKING_TABLE);
    await client.query("COMMIT");
    for (const file of plan.pending) {
      if (!(await apply(client, file))) {
        process.exitCode = 1;
        return;
      }
    }
    console.log("\nDone.\n");
  } finally {
    client.release();
    await pool.end();
  }
}

/** Connection failures arrive as WebSocket events, not Errors; make them readable. */
function describeError(error: unknown) {
  if (error instanceof Error) return error.message;
  const event = error as { message?: string; error?: unknown; type?: string };
  if (event?.error instanceof Error) return event.error.message;
  if (event?.message) return event.message;
  if (event?.type === "error") return "could not connect to the database (check DATABASE_URL)";
  return String(error);
}

main().catch((error) => {
  console.error(`\n${redactSecrets(describeError(error))}\n`);
  process.exit(1);
});
