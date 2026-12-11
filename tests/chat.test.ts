// The whole chat flow on a real Postgres (PGlite), with fake embeddings and a
// scripted chat model, checking exactly what ends up in the database.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forCustomer, loadHistory, saveTicketContact, sendMessage } from "@/lib/chat/service";
import type { Db } from "@/lib/db";
import { ingestDocument } from "@/lib/documents/ingest";
import type { CompleteJson } from "@/lib/llm/chat";
import { keywordQuery, retrievePassages } from "@/lib/rag/retrieve";
import { buildDocx, toPlainText } from "../scripts/lib/doc-builders";
import { CLINIC_INFO, SERVICES_AND_PRICES } from "../scripts/lib/sample-content";
import { createTestDb, fakeEmbed } from "./helpers/test-db";

let pg: PGlite;
let db: Db;
beforeAll(async () => {
  ({ pg, db } = await createTestDb());
  await ingestDocument({ filename: "clinic-info.txt", bytes: new TextEncoder().encode(toPlainText(CLINIC_INFO)) }, { db, embed: fakeEmbed });
  await ingestDocument({ filename: "services-and-prices.docx", bytes: buildDocx(SERVICES_AND_PRICES) }, { db, embed: fakeEmbed });
}, 60_000);
afterAll(async () => pg?.close());

/** A scripted model: returns `reply`, but cites whichever passage contains `quote`. */
function modelThatQuotes(quote: string, answer: string): CompleteJson {
  return (async (messages: { content: string }[]) => {
    const prompt = messages[1].content;
    const n = [...prompt.matchAll(/<passage number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/passage>/g)].find((m) => m[2].includes(quote))?.[1];
    return n
      ? { intent: "question", answerable: true, answer, citations: [{ passage: Number(n), quote }] }
      : { intent: "question", answerable: false, answer: "", citations: [] };
  }) as CompleteJson;
}
const model = (reply: object): CompleteJson => (async () => ({ answer: "", citations: [], ...reply })) as CompleteJson;

describe("retrievePassages", () => {
  it("finds the passage by meaning and by exact keyword", async () => {
    const [best] = await retrievePassages("How much does teeth whitening cost?", { db, embed: fakeEmbed });
    expect(best.content).toContain("RM 1,200");
    const xray = await retrievePassages("x-rays", { db, embed: fakeEmbed });
    expect(xray.some((p) => p.content.includes("two X-rays"))).toBe(true);
    expect(keywordQuery("How much is it? How much!")).toBe("how | much | is | it");
  });
});

describe("sendMessage", () => {
  it("starts a conversation and saves the answer with its citation", async () => {
    const result = await sendMessage(
      { message: "How much is whitening?" },
      { db, embed: fakeEmbed, completeJson: modelThatQuotes("in one visit: RM 1,200", "Whitening costs RM 1,200.") },
    );
    expect(result.isNew).toBe(true);
    expect(result.reply).toMatchObject({ outcome: "answered", content: "Whitening costs RM 1,200.", ticket: null });
    expect(result.reply.citations[0]).toMatchObject({ documentName: "services-and-prices.docx", quote: "in one visit: RM 1,200" });

    const history = await loadHistory(db, result.conversationId);
    expect(history.map((m) => [m.role, m.outcome])).toEqual([
      ["customer", null],
      ["assistant", "answered"],
    ]);
    expect(history[1].citations).toHaveLength(1);

    // The customer's browser gets the answer but not the sources (those are for the dashboard).
    const sent = forCustomer(result.reply);
    expect(sent).toMatchObject({ outcome: "answered", content: "Whitening costs RM 1,200." });
    expect(sent).not.toHaveProperty("citations");
    expect(history.map(forCustomer).some((m) => "citations" in m)).toBe(false);
    expect(history[1].citations).toHaveLength(1); // forCustomer doesn't change the original
  });

  it("opens a ticket when unsure, lists it as unanswered, and accepts contact details", async () => {
    const { conversationId, reply } = await sendMessage(
      { message: "Do you offer dental implants?" },
      { db, embed: fakeEmbed, completeJson: model({ intent: "question", answerable: false }) },
    );
    expect(reply.outcome).toBe("not_confident");
    expect(reply.ticket).toEqual({ id: expect.any(String), contactGiven: false });

    const [unanswered] = await db.query<{ question: string }>("SELECT question FROM unanswered_questions");
    expect(unanswered.question).toBe("Do you offer dental implants?");

    await saveTicketContact(db, conversationId, { ticketId: reply.ticket!.id, email: "Pat@Example.com" });
    const [ticket] = await db.query<{ contact_email: string }>("SELECT contact_email FROM tickets WHERE id = $1", [reply.ticket!.id]);
    expect(ticket.contact_email).toBe("pat@example.com");
    expect((await loadHistory(db, conversationId))[1].ticket).toEqual({ id: reply.ticket!.id, contactGiven: true });
  });

  it("keeps 'talk to a person' tickets out of the unanswered-questions list", async () => {
    const before = (await db.query("SELECT * FROM unanswered_questions")).length;
    const { reply } = await sendMessage(
      { message: "Can I speak to a human?" },
      { db, embed: fakeEmbed, completeJson: model({ intent: "human", answerable: false }) },
    );
    expect(reply.outcome).toBe("handoff");
    expect((await db.query("SELECT * FROM unanswered_questions")).length).toBe(before);
  });

  it("never lets one customer touch another's ticket", async () => {
    const mine = await sendMessage({ message: "Is there wifi?" }, { db, embed: fakeEmbed, completeJson: model({ intent: "question", answerable: false }) });
    const other = await sendMessage({ message: "hello" }, { db, embed: fakeEmbed, completeJson: model({ intent: "smalltalk", answerable: false }) });
    await expect(
      saveTicketContact(db, other.conversationId, { ticketId: mine.reply.ticket!.id, phone: "+1 555 0199" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("continues an existing conversation, and starts a new one for an unknown id", async () => {
    const first = await sendMessage({ message: "hi" }, { db, embed: fakeEmbed, completeJson: model({ intent: "smalltalk", answerable: false }) });
    const second = await sendMessage(
      { conversationId: first.conversationId, message: "thanks" },
      { db, embed: fakeEmbed, completeJson: model({ intent: "smalltalk", answerable: false }) },
    );
    expect(second).toMatchObject({ conversationId: first.conversationId, isNew: false });
    const forged = await sendMessage(
      { conversationId: "00000000-0000-4000-8000-000000000000", message: "hi" },
      { db, embed: fakeEmbed, completeJson: model({ intent: "smalltalk", answerable: false }) },
    );
    expect(forged.isNew).toBe(true);
  });

  it("refuses empty and oversized messages", async () => {
    const deps = { db, embed: fakeEmbed, completeJson: model({ intent: "smalltalk", answerable: false }) };
    await expect(sendMessage({ message: "   " }, deps)).rejects.toMatchObject({ status: 400 });
    await expect(sendMessage({ message: "x".repeat(1001) }, deps)).rejects.toMatchObject({ status: 413 });
  });
});
