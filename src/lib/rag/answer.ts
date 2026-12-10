// Decides what the assistant says, and whether a human needs to step in.
//
// The model's own "I can answer this" is not trusted on its own. An answer is
// only shown if it passes a grounding check: every citation must point at a
// passage we actually sent, and its quote must really appear in that passage.
// A model that invents a fact usually can't also produce a real quote for
// it. One retry with feedback is allowed; if the answer still isn't
// grounded, the assistant says it isn't sure and a ticket is opened.
//
// Search similarity alone can't make this call: in milestone 3, an
// unanswerable question scored 0.58 against the documents while a correct
// match scored 0.59. So the score is recorded (to tune later), not used as a gate.
import "server-only";
import { z } from "zod";
import { CLINIC, findService } from "@/lib/clinic";
import { LlmError, type ChatMessage, type CompleteJson } from "@/lib/llm/chat";
import { addDays, isIsoDate, localDate } from "@/lib/time";
import { systemPrompt, userPrompt, type HistoryTurn } from "./prompt";
import type { Passage } from "./retrieve";

export const REPLIES = {
  notConfident:
    "I'm not sure about that, and I'd rather not guess. I've passed your question to our team. Leave your email or phone number below and they'll get back to you.",
  handoff:
    "Of course. I've let our team know you'd like to talk to someone. Leave your email or phone number below and they'll contact you.",
  booking: "Happy to help you book. Choose a service and a time below.",
  bookingChange:
    "Our team can move or cancel your appointment. I've passed your request on. Leave your email or phone number below and they'll contact you.",
  smalltalk: "Hello! I can answer questions about our treatments, prices, opening hours and policies.",
  error: "Sorry, I'm having trouble answering right now. Please try again in a minute.",
};

export const ModelReply = z.object({
  intent: z.enum(["question", "booking", "human", "smalltalk"]),
  answerable: z.boolean(),
  answer: z.string().max(3000).default(""),
  citations: z.array(z.object({ passage: z.number().int(), quote: z.string().max(600) })).max(8).default([]),
  // Optional and forgiving: a bad booking hint is ignored, never an error.
  booking: z
    .object({
      action: z.enum(["new", "change"]).catch("new"),
      service: z.string().nullish().catch(null),
      date: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null),
});
type ModelReply = z.infer<typeof ModelReply>;

export type Outcome = "answered" | "not_confident" | "handoff" | "smalltalk" | "booking" | "error";
export type Citation = { passage: number; chunkId: number; documentName: string; page: number | null; quote: string };
/** What the model heard in a booking request, to pre-fill the form. The customer still chooses. */
export type BookingHint = { serviceId: string | null; date: string | null };

export type Decision = {
  outcome: Outcome;
  reply: string;
  citations: Citation[];
  ticket: null | "not_confident" | "requested_human";
  booking?: BookingHint;
};

/** Keeps only hints we can use: a real service, and a date in the booking window. */
export function bookingHint(raw: ModelReply["booking"], today: Date): BookingHint {
  const service = findService(raw?.service ?? null);
  const first = localDate(today, CLINIC.timeZone);
  const last = addDays(first, CLINIC.bookingHorizonDays);
  const date = isIsoDate(raw?.date) && raw.date >= first && raw.date <= last ? raw.date : null;
  return { serviceId: service?.id ?? null, date };
}

/**
 * Models sometimes write typographic look-alikes: a non-breaking hyphen
 * (U+2011) in "step‑free", a narrow no-break space (U+202F) in "Lena Park".
 * They look identical but don't match the document's plain characters, which
 * made the grounding check reject correct answers (found by the evaluation).
 */
export function plainTypography(text: string) {
  return text
    .replace(/[    ]/g, " ") // no-break / thin spaces
    .replace(/[‐‑‒–—−]/g, "-"); // hyphens, dashes, minus
}

/** Lowercase, plain characters, single spaces, no surrounding punctuation or "...". */
export function normalizeForQuote(text: string) {
  return plainTypography(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/^[\s"'.,;:…-]+|[\s"'.,;:…-]+$/g, "")
    .trim();
}

/** True if the quote (possibly shortened with "...") appears in the passage. */
export function quoteIsInPassage(quote: string, passage: string) {
  const haystack = normalizeForQuote(passage);
  const parts = quote.split(/\.\.\.|…/).map(normalizeForQuote).filter(Boolean);
  // A one-word "quote" proves little ("the"), unless it's a number like "$350".
  const meaningful = (part: string) => part.split(" ").length >= 2 || /\d/.test(part);
  return parts.length > 0 && parts.every((part) => meaningful(part) && haystack.includes(part));
}

/** Returns the checked citations, or a description of what's wrong. */
export function checkCitations(reply: ModelReply, passages: Passage[]): { ok: true; citations: Citation[] } | { ok: false; problem: string } {
  if (!reply.answer.trim()) return { ok: false, problem: "The answer is empty." };
  if (!reply.citations.length) return { ok: false, problem: "The answer has no citations." };
  const citations: Citation[] = [];
  for (const c of reply.citations) {
    const passage = passages.find((p) => p.n === c.passage);
    if (!passage) return { ok: false, problem: `Passage ${c.passage} does not exist.` };
    if (!quoteIsInPassage(c.quote, passage.content)) {
      return { ok: false, problem: `The quote "${c.quote.slice(0, 80)}" is not in passage ${c.passage}.` };
    }
    if (!citations.some((x) => x.passage === c.passage && x.quote === c.quote)) {
      citations.push({ passage: c.passage, chunkId: passage.chunkId, documentName: passage.documentName, page: passage.page, quote: c.quote.trim() });
    }
  }
  return { ok: true, citations };
}

export async function decideReply(input: {
  message: string;
  history: HistoryTurn[];
  passages: Passage[];
  completeJson: CompleteJson;
  today?: Date;
}): Promise<Decision> {
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(input.today ?? new Date()) },
    { role: "user", content: userPrompt(input.passages, input.history, input.message) },
  ];

  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: ModelReply;
    try {
      reply = await input.completeJson(messages, ModelReply);
    } catch (error) {
      if (error instanceof LlmError) {
        console.error(error.message);
        return { outcome: "error", reply: REPLIES.error, citations: [], ticket: null };
      }
      throw error;
    }

    switch (reply.intent) {
      case "smalltalk": {
        const text = plainTypography(reply.answer).trim();
        return { outcome: "smalltalk", reply: text && text.length <= 300 ? text : REPLIES.smalltalk, citations: [], ticket: null };
      }
      case "booking":
        // Moving or cancelling needs a person (we'd have to check who they are).
        if (reply.booking?.action === "change") {
          return { outcome: "handoff", reply: REPLIES.bookingChange, citations: [], ticket: "requested_human" };
        }
        return {
          outcome: "booking",
          reply: REPLIES.booking,
          citations: [],
          ticket: null,
          booking: bookingHint(reply.booking, input.today ?? new Date()),
        };
      case "human":
        return { outcome: "handoff", reply: REPLIES.handoff, citations: [], ticket: "requested_human" };
    }

    if (!reply.answerable) break;
    const checked = checkCitations(reply, input.passages);
    if (checked.ok) return { outcome: "answered", reply: plainTypography(reply.answer).trim(), citations: checked.citations, ticket: null };

    // Show the model its mistake once, then give up rather than risk a wrong answer.
    messages.push(
      { role: "assistant", content: JSON.stringify(reply) },
      {
        role: "user",
        content: `${checked.problem} Every quote must be copied exactly from the passage it cites. If the passages don't answer the question, set "answerable" to false.`,
      },
    );
  }
  return { outcome: "not_confident", reply: REPLIES.notConfident, citations: [], ticket: "not_confident" };
}
