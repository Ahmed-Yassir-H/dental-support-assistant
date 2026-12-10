// npm run sample-docs:load -- --target=<database>
//
// Uploads the four fictional clinic documents in sample-docs/ through the
// same pipeline as the upload page (file checks, text extraction, chunking,
// embeddings), so a fresh setup has a working assistant in one command.
// Files that are already uploaded are skipped. --target must name the
// database in DATABASE_URL (the "Destructive script guard" pattern).
import { loadEnvConfig } from "@next/env";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { UploadError } from "../src/lib/documents/file-type";
import { ingestDocument } from "../src/lib/documents/ingest";
import { getEnv } from "../src/lib/env";
import { getEmbedder } from "../src/lib/llm/embeddings";

async function main() {
  loadEnvConfig(process.cwd(), true);
  const url = getEnv().databaseUrl;
  if (!url) throw new Error("DATABASE_URL is not set in .env.local.");
  const database = new URL(url).hostname.split(".")[0].replace(/-pooler$/, "");
  const target = process.argv.find((a) => a.startsWith("--target="))?.slice("--target=".length);
  if (target !== database) {
    console.error(`\nThis uploads documents into the database "${database}".\nIf that is the right one, run again with --target=${database}\n`);
    process.exit(1);
  }

  const dir = path.join(process.cwd(), "sample-docs");
  const deps = { db: getDb(), embed: getEmbedder() };
  const existing = new Set((await deps.db.query<{ filename: string }>("SELECT filename FROM documents")).map((d) => d.filename));
  for (const filename of fs.readdirSync(dir).filter((f) => /\.(pdf|docx|txt)$/i.test(f)).sort()) {
    // Skip by name too: a regenerated file can differ in bytes but not in content.
    if (existing.has(filename)) {
      console.log(`skipped  ${filename} (a document with this name is already uploaded)`);
      continue;
    }
    try {
      const result = await ingestDocument({ filename, bytes: new Uint8Array(fs.readFileSync(path.join(dir, filename))) }, deps);
      console.log(`added    ${filename}: ${result.chunkCount} passages`);
    } catch (error) {
      if (error instanceof UploadError && error.status === 409) console.log(`skipped  ${filename} (already uploaded)`);
      else throw error;
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
