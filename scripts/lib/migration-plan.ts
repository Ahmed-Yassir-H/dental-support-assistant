// The "thinking" part of the migration runner, kept free of database code so
// it can be unit-tested: which files exist, which are already applied, which
// were edited after being applied, and what should run next.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type MigrationFile = { filename: string; sql: string; checksum: string };
export type AppliedMigration = { filename: string; checksum: string };

/** 0001_create_documents.sql: four digits, underscore, lowercase words. */
const FILE_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
/**
 * The runner wraps each file in its own transaction, so files must not start
 * or end one themselves. (PL/pgSQL "BEGIN" inside a function has no semicolon
 * after it, so it doesn't match.)
 */
const TRANSACTION_CONTROL = /^\s*(begin|start\s+transaction|commit|rollback)\s*;/im;

/**
 * Fingerprint of a file's contents. Windows and Linux line endings give the
 * same result, so a checkout on another machine doesn't look "edited".
 */
export function checksum(sql: string) {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

export function parseMigrationFiles(entries: { filename: string; sql: string }[]): MigrationFile[] {
  const problems: string[] = [];
  const byNumber = new Map<string, string>();

  for (const { filename, sql } of entries) {
    const match = FILE_NAME.exec(filename);
    if (!match) {
      problems.push(`${filename}: name must look like 0001_short_description.sql`);
      continue;
    }
    const other = byNumber.get(match[1]);
    if (other) problems.push(`${filename} and ${other} share the number ${match[1]}`);
    byNumber.set(match[1], filename);
    if (TRANSACTION_CONTROL.test(sql)) {
      problems.push(`${filename}: remove BEGIN/COMMIT, the runner adds a transaction itself`);
    }
    if (!sql.trim()) problems.push(`${filename}: file is empty`);
  }

  if (problems.length) throw new Error(`Migration files have problems:\n- ${problems.join("\n- ")}`);

  return entries
    .map(({ filename, sql }) => ({ filename, sql, checksum: checksum(sql) }))
    .sort((a, b) => a.filename.localeCompare(b.filename));
}

export function readMigrationDir(dir: string): MigrationFile[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .map((filename) => ({ filename, sql: fs.readFileSync(path.join(dir, filename), "utf8") }));
  return parseMigrationFiles(entries);
}

export function planMigrations(files: MigrationFile[], applied: AppliedMigration[]) {
  const appliedChecksums = new Map(applied.map((m) => [m.filename, m.checksum]));
  const lastApplied = [...appliedChecksums.keys()].sort().at(-1);

  const pending = files.filter((f) => !appliedChecksums.has(f.filename));
  return {
    pending,
    /** Applied files whose contents changed since. Never edit those: add a new file. */
    changed: files
      .filter((f) => appliedChecksums.has(f.filename) && appliedChecksums.get(f.filename) !== f.checksum)
      .map((f) => f.filename),
    /** Recorded as applied, but the file is gone. */
    missing: applied.filter((m) => !files.some((f) => f.filename === m.filename)).map((m) => m.filename),
    /** New files numbered lower than one already applied (usually after merging branches). */
    outOfOrder: lastApplied ? pending.filter((f) => f.filename < lastApplied).map((f) => f.filename) : [],
  };
}

/** Postgres reports errors by character position; people think in line numbers. */
export function lineAt(sql: string, position: number | string | undefined) {
  const pos = Number(position);
  if (!Number.isFinite(pos) || pos < 1) return undefined;
  return sql.slice(0, pos - 1).split("\n").length;
}
