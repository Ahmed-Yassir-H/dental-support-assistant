// A real, empty Postgres (PGlite + pgvector) with all migrations applied,
// wrapped in the same `Db` interface the app uses with Neon.
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import path from "node:path";
import type { Db } from "@/lib/db";
import { readMigrationDir } from "../../scripts/lib/migration-plan";

export async function createTestDb() {
  const pg = new PGlite({ extensions: { vector } });
  for (const file of readMigrationDir(path.join(process.cwd(), "db", "migrations"))) {
    await pg.exec(file.sql);
  }
  const db: Db = {
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    transaction: async (queries) => {
      await pg.transaction(async (tx) => {
        for (const q of queries) await tx.query(q.text, q.params ?? []);
      });
    },
  };
  return { pg, db };
}

const STOPWORDS = new Set(
  "a an and are as at be by can do does for from how i if in is it much of on or our the to we what when where which who will with you your".split(" "),
);

/**
 * A stand-in for the embedding API: every meaningful word (filler words
 * dropped, plurals made singular) adds 1 to one of 768 slots, so texts that
 * share words point in similar directions. Far cruder than a real model, but
 * enough to check that search returns the passage that matches a question.
 */
export async function fakeEmbed(texts: string[]) {
  return texts.map((text) => {
    const vector = new Array(768).fill(0);
    const words = (text.toLowerCase().match(/[a-z0-9$]+/g) ?? [])
      .filter((w) => !STOPWORDS.has(w))
      .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
    for (const word of words) {
      let hash = 2166136261;
      for (const ch of word) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
      vector[Math.abs(hash) % 768] += 1;
    }
    vector[0] += 0.001; // never all zeros
    const length = Math.hypot(...vector);
    return vector.map((x) => x / length);
  });
}
