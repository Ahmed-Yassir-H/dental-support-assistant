// One chat turn: save the customer's message, find passages, decide the
// reply, save the reply with its citations, and open a ticket if needed.
//
// Customers are anonymous. Their conversation id is kept in an HttpOnly
// cookie (see the API route), and every read or write here is scoped to that
// id, so one customer can never see or change another's conversation.
import "server-only";
import type { Db } from "@/lib/db";
import type { CompleteJson } from "@/lib/llm/chat";
import { EmbeddingError, type EmbedFn } from "@/lib/llm/embeddings";
import { decideReply, guessLanguage, REPLIES, type BookingHint, type Decision, type Outcome } from "@/lib/rag/answer";
import type { HistoryTurn } from "@/lib/rag/prompt";
import { retrievePassages, type Passage } from "@/lib/rag/retrieve";

export const MAX_MESSAGE_CHARS = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A problem with the customer's request, with the HTTP status to send. */
export class ChatError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ChatError";
  }
}

export type ChatCitation = { position: number; documentName: string; page: number | null; quote: string };
export type ChatMessageView = {
  id: number;
  role: "customer" | "assistant";
  content: string;
  outcome: Outcome | null;
  citations: ChatCitation[];
  /** For replies that opened a ticket: its id, and whether contact details were left. */
  ticket: { id: string; contactGiven: boolean } | null;
  /** Only on a live booking reply: what to pre-fill in the booking form. */
  booking?: BookingHint;
};

/**
 * What the customer's browser receives: everything except the sources.
 * Every answer is still checked against its sources before it's shown, and
 * they're saved for the clinic's dashboard; patients just don't need them
 * (file names and quotes made the chat look cluttered and technical).
 */
export type CustomerMessage = Omit<ChatMessageView, "citations">;
export function forCustomer(message: ChatMessageView): CustomerMessage {
  const visible: Partial<ChatMessageView> = { ...message };
  delete visible.citations;
  return visible as CustomerMessage;
}

type Deps = { db: Db; embed: EmbedFn; completeJson: CompleteJson };

/** The conversation for this cookie value, or null if it doesn't exist. */
export async function findConversation(db: Db, id: string | undefined) {
  if (!id || !UUID.test(id)) return null;
  const [row] = await db.query<{ id: string }>("SELECT id FROM conversations WHERE id = $1", [id]);
  return row?.id ?? null;
}

/** Short follow-ups ("and for kids?") are searched together with the previous question. */
function searchText(message: string, history: HistoryTurn[]) {
  const previous = [...history].reverse().find((t) => t.role === "customer");
  return previous && message.split(/\s+/).length < 6 ? `${previous.content} ${message}` : message;
}

export async function sendMessage(input: { conversationId?: string; message: string }, deps: Deps) {
  const text = input.message.trim();
  if (!text) throw new ChatError("Type a message first.", 400);
  if (text.length > MAX_MESSAGE_CHARS) throw new ChatError(`Messages can be at most ${MAX_MESSAGE_CHARS} characters.`, 413);

  let conversationId = await findConversation(deps.db, input.conversationId);
  const isNew = !conversationId;
  if (!conversationId) {
    [{ id: conversationId }] = await deps.db.query<{ id: string }>("INSERT INTO conversations DEFAULT VALUES RETURNING id");
  }

  // The last few turns, so follow-up questions make sense. Saved before
  // retrieval, so the customer's message is kept even if a later step fails.
  const history = (
    await deps.db.query<HistoryTurn>(
      `SELECT role, left(content, 500) AS content FROM messages
        WHERE conversation_id = $1 ORDER BY created_at DESC, id DESC LIMIT 6`,
      [conversationId],
    )
  ).reverse();
  const [customerMessage] = await deps.db.query<{ id: number }>(
    "INSERT INTO messages (conversation_id, role, content) VALUES ($1, 'customer', $2) RETURNING id",
    [conversationId, text],
  );

  let passages: Passage[] = [];
  let decision: Decision;
  try {
    passages = await retrievePassages(searchText(text, history), deps);
    decision = await decideReply({ message: text, history, passages, completeJson: deps.completeJson });
  } catch (error) {
    if (!(error instanceof EmbeddingError)) throw error;
    console.error(error.message);
    decision = { outcome: "error", reply: REPLIES[guessLanguage(text)].error, citations: [], ticket: null };
  }

  // Reply, citations, ticket and "last active" time in ONE statement, so
  // they're saved together or not at all.
  const [saved] = await deps.db.query<{ reply_id: number; ticket_id: string | null }>(
    `WITH reply AS (
       INSERT INTO messages (conversation_id, role, content, outcome, top_similarity)
       VALUES ($1, 'assistant', $2, $3, $4) RETURNING id
     ), cited AS (
       INSERT INTO message_citations (message_id, position, chunk_id, document_name, quote)
       SELECT reply.id, c.position, c.chunk_id, c.document_name, c.quote
         FROM reply, jsonb_to_recordset($5::jsonb) AS c(position int, chunk_id bigint, document_name text, quote text)
     ), ticket AS (
       INSERT INTO tickets (message_id, reason)
       SELECT $6::bigint, $7::text WHERE $7::text IS NOT NULL
       RETURNING id
     ), touched AS (
       UPDATE conversations SET last_message_at = now() WHERE id = $1
     )
     SELECT (SELECT id FROM reply) AS reply_id, (SELECT id FROM ticket) AS ticket_id`,
    [
      conversationId,
      decision.reply,
      decision.outcome,
      passages[0]?.similarity ?? null,
      JSON.stringify(
        decision.citations.map((c, i) => ({ position: i + 1, chunk_id: c.chunkId, document_name: c.documentName, quote: c.quote })),
      ),
      customerMessage.id,
      decision.ticket,
    ],
  );

  const reply: ChatMessageView = {
    id: Number(saved.reply_id),
    role: "assistant",
    content: decision.reply,
    outcome: decision.outcome,
    citations: decision.citations.map((c, i) => ({ position: i + 1, documentName: c.documentName, page: c.page, quote: c.quote })),
    ticket: saved.ticket_id ? { id: saved.ticket_id, contactGiven: false } : null,
    ...(decision.booking ? { booking: decision.booking } : {}),
  };
  return { conversationId, isNew, reply };
}

/** The conversation so far, oldest first, with citations and ticket status. */
export async function loadHistory(db: Db, conversationId: string): Promise<ChatMessageView[]> {
  const rows = await db.query<{
    id: number;
    role: "customer" | "assistant";
    content: string;
    outcome: Outcome | null;
    citations: ChatCitation[];
    ticket_id: string | null;
    contact_given: boolean | null;
  }>(
    `SELECT m.id, m.role, m.content, m.outcome,
            coalesce((SELECT json_agg(json_build_object(
                        'position', c.position, 'documentName', c.document_name,
                        'page', ch.page, 'quote', c.quote) ORDER BY c.position)
                        FROM message_citations c
                        LEFT JOIN document_chunks ch ON ch.id = c.chunk_id
                       WHERE c.message_id = m.id), '[]'::json) AS citations,
            t.id AS ticket_id,
            (t.contact_email IS NOT NULL OR t.contact_phone IS NOT NULL) AS contact_given
       FROM messages m
       -- A ticket hangs off the customer's question; show it on the reply after it.
       LEFT JOIN LATERAL (
         SELECT tk.* FROM messages q JOIN tickets tk ON tk.message_id = q.id
          WHERE m.role = 'assistant' AND q.conversation_id = m.conversation_id
            AND q.role = 'customer' AND q.id < m.id
          ORDER BY q.id DESC LIMIT 1
       ) t ON m.outcome IN ('not_confident', 'handoff')
      WHERE m.conversation_id = $1
      ORDER BY m.created_at, m.id
      LIMIT 100`,
    [conversationId],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    role: r.role,
    content: r.content,
    outcome: r.outcome,
    citations: r.citations,
    ticket: r.ticket_id ? { id: r.ticket_id, contactGiven: Boolean(r.contact_given) } : null,
  }));
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9 ()-]{6,20}$/;

/** Adds contact details to a ticket, only if it belongs to this conversation. */
export async function saveTicketContact(
  db: Db,
  conversationId: string,
  input: { ticketId: string; name?: string; email?: string; phone?: string },
) {
  const name = input.name?.trim().slice(0, 100) || null;
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone?.trim() || null;
  if (!email && !phone) throw new ChatError("Leave an email address or a phone number.", 400);
  if (email && !EMAIL.test(email)) throw new ChatError("That email address doesn't look right.", 400);
  if (phone && !PHONE.test(phone)) throw new ChatError("That phone number doesn't look right.", 400);
  if (!UUID.test(input.ticketId)) throw new ChatError("Unknown ticket.", 404);

  const updated = await db.query(
    `UPDATE tickets t SET contact_name = $3, contact_email = $4, contact_phone = $5
       FROM messages m
      WHERE t.id = $1 AND m.id = t.message_id AND m.conversation_id = $2 AND t.status = 'open'
      RETURNING t.id`,
    [input.ticketId, conversationId, name, email, phone],
  );
  if (!updated.length) throw new ChatError("Unknown ticket.", 404);
}
