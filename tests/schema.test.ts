// Runs every migration on a real Postgres (PGlite: Postgres compiled to
// WebAssembly, running inside the test process, with pgvector), then tries to
// break each rule the schema promises. No Neon account or network needed.
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readMigrationDir } from "../scripts/lib/migration-plan";

let db: PGlite;

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  // Same files, same order, same rule checks as `npm run db:migrate`.
  for (const file of readMigrationDir(path.join(process.cwd(), "db", "migrations"))) {
    await db.exec(file.sql);
  }
}, 60_000);

afterAll(async () => {
  await db?.close();
});

/** A 768-number embedding pointing mostly in one direction, for search tests. */
const embedding = (direction: number) =>
  `[${Array.from({ length: 768 }, (_, i) => (i === direction ? 1 : 0.01)).join(",")}]`;
const hash = (n: number) => n.toString(16).padStart(64, "0");

async function one<T>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows[0];
}

async function newDocument(n: number, name = `doc-${n}.pdf`) {
  return one<{ id: string }>(
    `INSERT INTO documents (filename, file_type, size_bytes, content_hash, status)
     VALUES ($1, 'pdf', 1000, $2, 'ready') RETURNING id`,
    [name, hash(n)],
  );
}

async function newCustomerMessage(content: string) {
  const conversation = await one<{ id: string }>(
    "INSERT INTO conversations DEFAULT VALUES RETURNING id",
  );
  const message = await one<{ id: number }>(
    "INSERT INTO messages (conversation_id, role, content) VALUES ($1, 'customer', $2) RETURNING id",
    [conversation.id, content],
  );
  return { conversationId: conversation.id, messageId: message.id };
}

describe("schema 0001", () => {
  it("creates every table and the unanswered-questions view", async () => {
    const { rows } = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      "bookings",
      "conversations",
      "document_chunks",
      "documents",
      "message_citations",
      "messages",
      "owners",
      "rate_limits",
      "sessions",
      "tickets",
      "unanswered_questions",
    ]);
  });

  describe("documents and search", () => {
    it("refuses the same file twice, unknown types, and 'failed' without an error", async () => {
      await newDocument(1);
      await expect(newDocument(1, "same-bytes-new-name.pdf")).rejects.toThrow(/duplicate key/);
      await expect(
        db.query(
          "INSERT INTO documents (filename, file_type, size_bytes, content_hash) VALUES ('x.html', 'html', 1, $1)",
          [hash(2)],
        ),
      ).rejects.toThrow(/check constraint/);
      await expect(
        db.query(
          "INSERT INTO documents (filename, file_type, size_bytes, content_hash, status) VALUES ('x.pdf', 'pdf', 1, $1, 'failed')",
          [hash(3)],
        ),
      ).rejects.toThrow(/check constraint/);
    });

    it("finds the closest chunk by meaning and by keyword", async () => {
      const doc = await newDocument(10);
      const chunks = [
        "We are open Monday to Friday, 8am to 6pm.",
        "Invisalign clear aligners start from a free consultation.",
        "Teeth whitening takes about one hour.",
      ];
      for (const [i, content] of chunks.entries()) {
        await db.query(
          "INSERT INTO document_chunks (document_id, chunk_index, content, embedding) VALUES ($1, $2, $3, $4::vector)",
          [doc.id, i, content, embedding(i)],
        );
      }
      // <=> is pgvector's cosine distance: smaller = closer in meaning.
      const nearest = await one<{ content: string }>(
        "SELECT content FROM document_chunks ORDER BY embedding <=> $1::vector LIMIT 1",
        [embedding(2)],
      );
      expect(nearest.content).toMatch(/whitening/);

      const keyword = await one<{ content: string }>(
        "SELECT content FROM document_chunks WHERE search_text @@ websearch_to_tsquery('english', 'invisalign')",
      );
      expect(keyword.content).toMatch(/Invisalign/);
    });

    it("refuses an embedding of the wrong size", async () => {
      const doc = await newDocument(11);
      await expect(
        db.query(
          "INSERT INTO document_chunks (document_id, chunk_index, content, embedding) VALUES ($1, 0, 'x', '[1,2,3]'::vector)",
          [doc.id],
        ),
      ).rejects.toThrow(/768 dimensions/);
    });

    it("deleting a document removes its chunks but keeps old citations readable", async () => {
      const doc = await newDocument(12, "price-list.pdf");
      const chunk = await one<{ id: number }>(
        "INSERT INTO document_chunks (document_id, chunk_index, content, embedding) VALUES ($1, 0, 'A check-up costs $60.', $2::vector) RETURNING id",
        [doc.id, embedding(5)],
      );
      const { conversationId } = await newCustomerMessage("How much is a check-up?");
      const answer = await one<{ id: number }>(
        "INSERT INTO messages (conversation_id, role, content, outcome) VALUES ($1, 'assistant', 'A check-up costs $60 [1].', 'answered') RETURNING id",
        [conversationId],
      );
      await db.query(
        "INSERT INTO message_citations (message_id, position, chunk_id, document_name, quote) VALUES ($1, 1, $2, 'price-list.pdf', 'A check-up costs $60.')",
        [answer.id, chunk.id],
      );

      await db.query("DELETE FROM documents WHERE id = $1", [doc.id]);

      const left = await one<{ n: number }>(
        "SELECT count(*)::int AS n FROM document_chunks WHERE document_id = $1",
        [doc.id],
      );
      expect(left.n).toBe(0);
      const citation = await one<{ chunk_id: number | null; document_name: string; quote: string }>(
        "SELECT chunk_id, document_name, quote FROM message_citations WHERE message_id = $1",
        [answer.id],
      );
      expect(citation).toEqual({ chunk_id: null, document_name: "price-list.pdf", quote: "A check-up costs $60." });
    });
  });

  describe("messages and tickets", () => {
    it("only allows known roles, and an outcome exactly on assistant replies", async () => {
      const { conversationId } = await newCustomerMessage("hi");
      const insert = (role: string, outcome: string | null) =>
        db.query("INSERT INTO messages (conversation_id, role, content, outcome) VALUES ($1, $2, 'x', $3)", [
          conversationId,
          role,
          outcome,
        ]);
      await expect(insert("admin", null)).rejects.toThrow(/check constraint/);
      await expect(insert("assistant", null)).rejects.toThrow(/check constraint/);
      await expect(insert("customer", "answered")).rejects.toThrow(/check constraint/);
      await expect(insert("assistant", "not_confident")).resolves.toBeDefined();
    });

    it("refuses a resolved ticket without a resolved time, and two tickets for one question", async () => {
      const { messageId } = await newCustomerMessage("Do you treat children?");
      await expect(
        db.query("INSERT INTO tickets (message_id, status) VALUES ($1, 'resolved')", [messageId]),
      ).rejects.toThrow(/check constraint/);
      await db.query("INSERT INTO tickets (message_id) VALUES ($1)", [messageId]);
      await expect(db.query("INSERT INTO tickets (message_id) VALUES ($1)", [messageId])).rejects.toThrow(
        /duplicate key/,
      );
    });

    it("groups the same unanswered question asked in different ways", async () => {
      for (const text of ["Do you take NHS patients?", "  do you take nhs   PATIENTS? "]) {
        const { messageId } = await newCustomerMessage(text);
        await db.query("INSERT INTO tickets (message_id) VALUES ($1)", [messageId]);
      }
      const row = await one<{ times_asked: number; open_tickets: number }>(
        "SELECT times_asked::int, open_tickets::int FROM unanswered_questions WHERE question ILIKE '%nhs%'",
      );
      expect(row).toEqual({ times_asked: 2, open_tickets: 2 });
    });

    it("deleting a conversation deletes its messages and tickets", async () => {
      const { conversationId, messageId } = await newCustomerMessage("Can I bring my dog?");
      await db.query("INSERT INTO tickets (message_id) VALUES ($1)", [messageId]);
      await db.query("DELETE FROM conversations WHERE id = $1", [conversationId]);
      const left = await one<{ n: number }>("SELECT count(*)::int AS n FROM tickets WHERE message_id = $1", [
        messageId,
      ]);
      expect(left.n).toBe(0);
    });
  });

  describe("bookings", () => {
    const book = (start: string, end: string, status = "confirmed") =>
      db.query(
        `INSERT INTO bookings (customer_name, customer_email, service, starts_at, ends_at, status, cancelled_at)
         VALUES ('Sam', 'sam@example.com', 'Check-up', $1, $2, $3, CASE WHEN $3 = 'cancelled' THEN now() END)
         RETURNING id`,
        [start, end, status],
      );

    it("refuses overlapping confirmed bookings", async () => {
      await book("2027-01-04 09:00Z", "2027-01-04 09:30Z");
      await expect(book("2027-01-04 09:15Z", "2027-01-04 09:45Z")).rejects.toThrow(/exclusion constraint/);
      await expect(book("2027-01-04 08:00Z", "2027-01-04 12:00Z")).rejects.toThrow(/exclusion constraint/);
    });

    it("allows back-to-back bookings", async () => {
      await book("2027-01-05 09:00Z", "2027-01-05 09:30Z");
      await expect(book("2027-01-05 09:30Z", "2027-01-05 10:00Z")).resolves.toBeDefined();
    });

    it("frees the slot when a booking is cancelled", async () => {
      const first = await book("2027-01-06 09:00Z", "2027-01-06 09:30Z");
      const id = (first.rows[0] as { id: string }).id;
      await db.query("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [id]);
      await expect(book("2027-01-06 09:00Z", "2027-01-06 09:30Z")).resolves.toBeDefined();
    });

    it("refuses impossible bookings", async () => {
      await expect(book("2027-01-07 10:00Z", "2027-01-07 09:00Z")).rejects.toThrow(/check constraint/);
      await expect(
        db.query(
          "INSERT INTO bookings (customer_name, service, starts_at, ends_at) VALUES ('No Contact', 'Check-up', '2027-01-07 11:00Z', '2027-01-07 11:30Z')",
        ),
      ).rejects.toThrow(/check constraint/);
      await expect(
        db.query(
          "INSERT INTO bookings (customer_name, customer_phone, service, starts_at, ends_at, status) VALUES ('A', '+44 20 7946 0000', 'Check-up', '2027-01-07 12:00Z', '2027-01-07 12:30Z', 'cancelled')",
        ),
      ).rejects.toThrow(/check constraint/);
    });
  });

  describe("owners and sessions", () => {
    it("stores emails lowercase and unique, and needs a secret before two-step is on", async () => {
      await expect(
        db.query("INSERT INTO owners (email, password_hash) VALUES ('Owner@Clinic.test', 'h')"),
      ).rejects.toThrow(/check constraint/);
      await db.query("INSERT INTO owners (email, password_hash) VALUES ('owner@clinic.test', 'h')");
      await expect(
        db.query("INSERT INTO owners (email, password_hash) VALUES ('owner@clinic.test', 'h2')"),
      ).rejects.toThrow(/duplicate key/);
      await expect(
        db.query("INSERT INTO owners (email, password_hash, mfa_enabled) VALUES ('b@clinic.test', 'h', true)"),
      ).rejects.toThrow(/check constraint/);
    });

    it("stores only token hashes, and deleting an owner ends their sessions", async () => {
      const owner = await one<{ id: string }>(
        "INSERT INTO owners (email, password_hash) VALUES ('c@clinic.test', 'h') RETURNING id",
      );
      await expect(
        db.query(
          "INSERT INTO sessions (token_hash, owner_id, expires_at) VALUES ('raw-token', $1, now() + interval '1 day')",
          [owner.id],
        ),
      ).rejects.toThrow(/check constraint/);
      await db.query(
        "INSERT INTO sessions (token_hash, owner_id, expires_at) VALUES ($1, $2, now() + interval '1 day')",
        [hash(99), owner.id],
      );
      await db.query("DELETE FROM owners WHERE id = $1", [owner.id]);
      const left = await one<{ n: number }>("SELECT count(*)::int AS n FROM sessions WHERE owner_id = $1", [
        owner.id,
      ]);
      expect(left.n).toBe(0);
    });
  });
});
