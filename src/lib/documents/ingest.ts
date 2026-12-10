// The upload pipeline: check → extract → chunk → embed → save.
//
// The order is deliberate. Everything that can fail (bad file, unreadable PDF,
// embedding service down) happens BEFORE we write anything. Then the document
// and all its chunks are saved in one transaction, so the database never holds
// a half-processed document that the chat could cite.
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Db, Query } from "@/lib/db";
import { EmbeddingError, toVectorLiteral, type EmbedFn } from "@/lib/llm/embeddings";
import { chunkSections } from "./chunk";
import { extractSections } from "./extract";
import { checkUpload, UploadError } from "./file-type";

export type IngestResult = {
  id: string;
  filename: string;
  fileType: string;
  chunkCount: number;
  pageCount?: number;
};

export type DocumentRow = {
  id: string;
  filename: string;
  file_type: string;
  size_bytes: number;
  status: string;
  uploaded_at: Date | string;
  chunk_count: number;
};

/** "price-list_2026.pdf" -> "price list 2026": a readable title for search context. */
const titleFrom = (filename: string) => filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();

export async function ingestDocument(
  upload: { filename: string; bytes: Uint8Array },
  deps: { db: Db; embed: EmbedFn },
): Promise<IngestResult> {
  const { type, filename } = checkUpload(upload.filename, upload.bytes);
  const contentHash = createHash("sha256").update(upload.bytes).digest("hex");

  const [existing] = await deps.db.query<{ filename: string }>(
    "SELECT filename FROM documents WHERE content_hash = $1",
    [contentHash],
  );
  if (existing) throw new UploadError(`This file was already uploaded as "${existing.filename}".`, 409);

  const sections = await extractSections(type, upload.bytes);
  const chunks = chunkSections(sections);

  // Each chunk is embedded with its document's title in front, so a passage
  // like "It costs $60" still carries "price list" in its meaning. Only the
  // passage itself is stored and shown in citations.
  const title = titleFrom(filename);
  let vectors: number[][];
  try {
    vectors = await deps.embed(chunks.map((c) => `${title}\n\n${c.content}`));
  } catch (error) {
    if (error instanceof EmbeddingError) {
      throw new UploadError(`The embedding service failed, so nothing was saved. ${error.message}`, 502);
    }
    throw error;
  }

  const id = randomUUID();
  const queries: Query[] = [
    {
      text: `INSERT INTO documents (id, filename, file_type, size_bytes, content_hash, status)
             VALUES ($1, $2, $3, $4, $5, 'ready')`,
      params: [id, filename, type, upload.bytes.length, contentHash],
    },
    ...chunks.map((chunk, i) => ({
      text: `INSERT INTO document_chunks (document_id, chunk_index, content, page, embedding)
             VALUES ($1, $2, $3, $4, $5::vector)`,
      params: [id, chunk.index, chunk.content, chunk.page ?? null, toVectorLiteral(vectors[i])],
    })),
  ];
  try {
    await deps.db.transaction(queries);
  } catch (error) {
    // Two uploads of the same file at the same moment: the UNIQUE rule on
    // content_hash lets exactly one win.
    if (/duplicate key|unique/i.test(String((error as Error).message))) {
      throw new UploadError("This file was just uploaded.", 409);
    }
    throw error;
  }

  const pages = sections.filter((s) => s.page).length;
  return { id, filename, fileType: type, chunkCount: chunks.length, ...(pages ? { pageCount: pages } : {}) };
}

export async function listDocuments(db: Db) {
  return db.query<DocumentRow>(
    `SELECT d.id, d.filename, d.file_type, d.size_bytes, d.status, d.uploaded_at,
            count(c.id)::int AS chunk_count
       FROM documents d
       LEFT JOIN document_chunks c ON c.document_id = d.id
      GROUP BY d.id
      ORDER BY d.uploaded_at DESC`,
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Deletes a document; its chunks go with it (ON DELETE CASCADE). */
export async function deleteDocument(db: Db, id: string) {
  if (!UUID.test(id)) throw new UploadError("Not a valid document id.", 400);
  const deleted = await db.query("DELETE FROM documents WHERE id = $1 RETURNING id", [id]);
  if (!deleted.length) throw new UploadError("Document not found.", 404);
}
