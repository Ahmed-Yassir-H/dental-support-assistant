import { describe, expect, it } from "vitest";
import {
  checksum,
  lineAt,
  parseMigrationFiles,
  planMigrations,
} from "../scripts/lib/migration-plan";

const file = (filename: string, sql = "SELECT 1;") => ({ filename, sql });

describe("parseMigrationFiles", () => {
  it("sorts files by number", () => {
    const files = parseMigrationFiles([file("0002_b.sql"), file("0001_a.sql")]);
    expect(files.map((f) => f.filename)).toEqual(["0001_a.sql", "0002_b.sql"]);
  });

  it("rejects bad names, duplicate numbers, empty files and BEGIN/COMMIT", () => {
    expect(() => parseMigrationFiles([file("init.sql")])).toThrow(/0001_short_description/);
    expect(() => parseMigrationFiles([file("0001_a.sql"), file("0001_b.sql")])).toThrow(/share the number/);
    expect(() => parseMigrationFiles([file("0001_a.sql", "  \n")])).toThrow(/empty/);
    expect(() => parseMigrationFiles([file("0001_a.sql", "BEGIN;\nSELECT 1;\nCOMMIT;")])).toThrow(
      /remove BEGIN\/COMMIT/,
    );
  });

  it("allows PL/pgSQL blocks, whose BEGIN has no semicolon", () => {
    const sql = "DO $$\nBEGIN\n  RAISE NOTICE 'hi';\nEND\n$$;";
    expect(() => parseMigrationFiles([file("0001_a.sql", sql)])).not.toThrow();
  });
});

describe("checksum", () => {
  it("ignores Windows vs Unix line endings", () => {
    expect(checksum("a\r\nb\r\n")).toBe(checksum("a\nb\n"));
    expect(checksum("a\nb")).not.toBe(checksum("a\nc"));
  });
});

describe("planMigrations", () => {
  const files = parseMigrationFiles([file("0001_a.sql"), file("0002_b.sql"), file("0003_c.sql")]);
  const applied = (name: string, sql = "SELECT 1;") => ({ filename: name, checksum: checksum(sql) });

  it("lists only new files as pending", () => {
    const plan = planMigrations(files, [applied("0001_a.sql")]);
    expect(plan.pending.map((f) => f.filename)).toEqual(["0002_b.sql", "0003_c.sql"]);
    expect(plan.changed).toEqual([]);
  });

  it("detects a file edited after it was applied", () => {
    const plan = planMigrations(files, [applied("0001_a.sql", "SELECT 2;")]);
    expect(plan.changed).toEqual(["0001_a.sql"]);
  });

  it("detects a new file numbered before an applied one", () => {
    const plan = planMigrations(files, [applied("0001_a.sql"), applied("0003_c.sql")]);
    expect(plan.outOfOrder).toEqual(["0002_b.sql"]);
  });

  it("detects an applied file that was deleted", () => {
    const plan = planMigrations(files, [applied("0001_a.sql"), applied("0000_gone.sql")]);
    expect(plan.missing).toEqual(["0000_gone.sql"]);
  });
});

describe("lineAt", () => {
  it("turns Postgres's character position into a line number", () => {
    const sql = "CREATE TABLE a (id int);\nCREATE TABLE b (oops);";
    expect(lineAt(sql, sql.indexOf("oops") + 1)).toBe(2);
    expect(lineAt(sql, undefined)).toBeUndefined();
  });
});
