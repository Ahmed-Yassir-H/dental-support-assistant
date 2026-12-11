// The whole upload pipeline against a real Postgres with pgvector, using the
// three sample clinic documents and a fake embedding API.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { deleteDocument, ingestDocument, listDocuments } from "@/lib/documents/ingest";
import { EmbeddingError, toVectorLiteral } from "@/lib/llm/embeddings";
import { buildDocx, buildPdf, toPlainText } from "../scripts/lib/doc-builders";
import { CLINIC_INFO, PATIENT_POLICIES, SERVICES_AND_PRICES } from "../scripts/lib/sample-content";
import { createTestDb, fakeEmbed } from "./helpers/test-db";

let pg: PGlite;
let db: Db;
beforeAll(async () => ({ pg, db } = await createTestDb()), 60_000);
afterAll(async () => pg?.close());

const samples = {
  txt: { filename: "clinic-info.txt", bytes: new TextEncoder().encode(toPlainText(CLINIC_INFO)) },
  docx: { filename: "services-and-prices.docx", bytes: buildDocx(SERVICES_AND_PRICES) },
  pdf: { filename: "patient-policies.pdf", bytes: buildPdf(PATIENT_POLICIES) },
};
const count = async (sql: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`))[0].n;

describe("ingestDocument", () => {
  it("stores all three sample documents with their passages", async () => {
    for (const sample of Object.values(samples)) {
      const result = await ingestDocument(sample, { db, embed: fakeEmbed });
      expect(result.chunkCount).toBeGreaterThan(0);
    }
    const documents = await listDocuments(db);
    expect(documents.map((d) => [d.filename, d.file_type, d.status]).sort()).toEqual([
      ["clinic-info.txt", "txt", "ready"],
      ["patient-policies.pdf", "pdf", "ready"],
      ["services-and-prices.docx", "docx", "ready"],
    ]);
    const pdfPages = await db.query<{ page: number }>(
      "SELECT DISTINCT c.page FROM document_chunks c JOIN documents d ON d.id = c.document_id WHERE d.file_type = 'pdf'",
    );
    expect(pdfPages).toEqual([{ page: 1 }]);
  });

  it("finds the right passage for a question (search works end to end)", async () => {
    const ask = async (question: string) => {
      const [vector] = await fakeEmbed([question]);
      const [best] = await db.query<{ content: string }>(
        "SELECT content FROM document_chunks ORDER BY embedding <=> $1::vector LIMIT 1",
        [toVectorLiteral(vector)],
      );
      return best.content;
    };
    expect(await ask("How much does teeth whitening cost?")).toContain("RM 1,200");
    expect(await ask("What is the fee for a late cancellation or missed appointment?")).toContain("RM 30 fee");
  });

  it("refuses the same file twice, even under a new name", async () => {
    await expect(
      ingestDocument({ ...samples.txt, filename: "copy-of-info.txt" }, { db, embed: fakeEmbed }),
    ).rejects.toThrow(/already uploaded as "clinic-info.txt"/);
  });

  it("refuses a disguised file and stores nothing", async () => {
    const before = await count("documents");
    await expect(
      ingestDocument({ filename: "harmless.txt", bytes: samples.pdf.bytes }, { db, embed: fakeEmbed }),
    ).rejects.toThrow(/really a PDF/);
    expect(await count("documents")).toBe(before);
  });

  it("saves nothing when the embedding service fails halfway", async () => {
    const before = [await count("documents"), await count("document_chunks")];
    const failing = async () => {
      throw new EmbeddingError("Embedding request failed (HTTP 503).");
    };
    const doc = { filename: "new-info.txt", bytes: new TextEncoder().encode("Brand new information about parking spaces.") };
    await expect(ingestDocument(doc, { db, embed: failing })).rejects.toMatchObject({ status: 502 });
    expect([await count("documents"), await count("document_chunks")]).toEqual(before);
  });

  it("deleting a document removes its passages", async () => {
    const [doc] = await db.query<{ id: string }>("SELECT id FROM documents WHERE filename = 'clinic-info.txt'");
    await deleteDocument(db, doc.id);
    expect(await count(`document_chunks WHERE document_id = '${doc.id}'`)).toBe(0);
    await expect(deleteDocument(db, doc.id)).rejects.toMatchObject({ status: 404 });
    await expect(deleteDocument(db, "not-a-uuid")).rejects.toMatchObject({ status: 400 });
  });
});
