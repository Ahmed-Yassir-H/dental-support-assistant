// Finds the passages most likely to answer a question ("retrieval").
//
// Two searches, merged:
// 1. By meaning: compare the question's embedding with every passage's
//    embedding (pgvector, cosine distance, HNSW index). Finds "children" for
//    "kids", but can miss exact terms.
// 2. By keyword: Postgres full-text search. Finds exact words like "X-rays"
//    or a dentist's name, but not synonyms.
// Reciprocal Rank Fusion merges the two lists: a passage scores 1/(60 + rank)
// in each list it appears in. Passages near the top of either list, or
// present in both, win. It needs no tuning between two incomparable scores.
import "server-only";
import type { Db } from "@/lib/db";
import { toVectorLiteral, type EmbedFn } from "@/lib/llm/embeddings";

export type Passage = {
  /** 1, 2, 3... as shown to the model and in citations. */
  n: number;
  chunkId: number;
  documentName: string;
  page: number | null;
  content: string;
  /** Cosine similarity to the question, -1 to 1 (higher = closer in meaning). */
  similarity: number;
};

type Row = { id: number; content: string; page: number | null; filename: string; similarity: number };

const RRF_K = 60;

/** "How much is whitening?" -> "how | much | is | whitening" (Postgres drops filler words itself). */
export function keywordQuery(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].slice(0, 30).join(" | ");
}

export async function retrievePassages(
  question: string,
  deps: { db: Db; embed: EmbedFn },
  { limit = 5, candidates = 12 } = {},
): Promise<Passage[]> {
  const [vector] = await deps.embed([question]);
  const literal = toVectorLiteral(vector);
  const columns = `c.id, c.content, c.page, d.filename,
                   (1 - (c.embedding <=> $1::vector))::float8 AS similarity`;

  const byMeaning = await deps.db.query<Row>(
    `SELECT ${columns}
       FROM document_chunks c JOIN documents d ON d.id = c.document_id
      WHERE d.status = 'ready'
      ORDER BY c.embedding <=> $1::vector
      LIMIT $2`,
    [literal, candidates],
  );

  const terms = keywordQuery(question);
  const byKeyword = terms
    ? await deps.db.query<Row>(
        `SELECT ${columns}
           FROM document_chunks c JOIN documents d ON d.id = c.document_id
          WHERE d.status = 'ready' AND c.search_text @@ to_tsquery('english', $2)
          ORDER BY ts_rank(c.search_text, to_tsquery('english', $2)) DESC
          LIMIT $3`,
        [literal, terms, candidates],
      )
    : [];

  const merged = new Map<number, { row: Row; score: number }>();
  for (const list of [byMeaning, byKeyword]) {
    list.forEach((row, rank) => {
      const entry = merged.get(row.id) ?? { row, score: 0 };
      entry.score += 1 / (RRF_K + rank + 1);
      merged.set(row.id, entry);
    });
  }

  return [...merged.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ row }, i) => ({
      n: i + 1,
      chunkId: Number(row.id),
      documentName: row.filename,
      page: row.page,
      content: row.content,
      similarity: Number(row.similarity),
    }));
}
