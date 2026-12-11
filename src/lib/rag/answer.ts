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

/** Languages the fixed replies come in. The model answers questions in any language. */
export type Lang = "en" | "ms" | "zh";

export const REPLIES: Record<Lang, Record<"notConfident" | "handoff" | "booking" | "bookingChange" | "smalltalk" | "error", string>> = {
  en: {
    notConfident:
      "I'm not sure about that, and I'd rather not guess. I've passed your question to our team. Leave your email or phone number below and they'll get back to you.",
    handoff:
      "Of course. I've let our team know you'd like to talk to someone. Leave your email or phone number below and they'll contact you.",
    booking: "Happy to help you book. Choose a service and a time below.",
    bookingChange:
      "Our team can move or cancel your appointment. I've passed your request on. Leave your email or phone number below and they'll contact you.",
    smalltalk: "Hello! I can answer questions about our treatments, prices, opening hours and policies.",
    error: "Sorry, I'm having trouble answering right now. Please try again in a minute.",
  },
  ms: {
    notConfident:
      "Maaf, saya tidak pasti tentang perkara itu dan saya tidak mahu meneka. Soalan anda telah dihantar kepada pasukan kami. Tinggalkan e-mel atau nombor telefon anda di bawah dan mereka akan menghubungi anda.",
    handoff:
      "Baiklah. Saya telah memaklumkan pasukan kami bahawa anda ingin bercakap dengan seseorang. Tinggalkan e-mel atau nombor telefon anda di bawah dan mereka akan menghubungi anda.",
    booking: "Dengan senang hati. Pilih rawatan dan masa di bawah.",
    bookingChange:
      "Pasukan kami boleh menukar atau membatalkan temujanji anda. Permintaan anda telah dihantar. Tinggalkan e-mel atau nombor telefon anda di bawah dan mereka akan menghubungi anda.",
    smalltalk: "Hai! Saya boleh menjawab soalan tentang rawatan, harga, waktu operasi dan polisi klinik kami.",
    error: "Maaf, saya menghadapi masalah untuk menjawab sekarang. Sila cuba lagi sebentar lagi.",
  },
  zh: {
    notConfident: "抱歉，这个问题我不太确定，我不想乱猜。我已经把您的问题转交给我们的团队。请在下面留下您的电邮或电话号码，他们会尽快联系您。",
    handoff: "好的。我已经通知我们的团队您想和工作人员沟通。请在下面留下您的电邮或电话号码，他们会联系您。",
    booking: "很乐意为您预约。请在下面选择治疗项目和时间。",
    bookingChange: "我们的团队可以帮您更改或取消预约。我已经转达您的请求。请在下面留下您的电邮或电话号码，他们会联系您。",
    smalltalk: "您好！我可以回答关于我们的治疗项目、价格、营业时间和诊所规定的问题。",
    error: "抱歉，我现在无法回答。请稍后再试。",
  },
};

// Common Malay words in short questions ("berapa harga scaling?", "buka hari Ahad?").
const MALAY_WORDS =
  /\b(berapa|harga|boleh|saya|anda|awak|ada|tak|tidak|nak|mahu|hendak|buka|tutup|hari|esok|untuk|dengan|klinik|gigi|temujanji|rawatan|bayar|kanak-kanak|anak|bila|mana|pukul|minggu|terima kasih|apa|ke|kah)\b/gi;

/**
 * A best guess at the customer's language, used only when the model's own
 * answer isn't available (the model call failed). Chinese characters decide
 * on their own; Malay needs at least two common Malay words.
 */
export function guessLanguage(text: string): Lang {
  if (/[\u3400-\u9fff]/.test(text)) return "zh";
  return (text.match(MALAY_WORDS)?.length ?? 0) >= 2 ? "ms" : "en";
}

export const ModelReply = z.object({
  intent: z.enum(["question", "booking", "human", "smalltalk"]),
  // Which language the fixed replies should use. Anything else falls back to English.
  language: z.enum(["en", "ms", "zh"]).catch("en"),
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

  let lang = guessLanguage(input.message);
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: ModelReply;
    try {
      reply = await input.completeJson(messages, ModelReply);
    } catch (error) {
      if (error instanceof LlmError) {
        console.error(error.message);
        return { outcome: "error", reply: REPLIES[lang].error, citations: [], ticket: null };
      }
      throw error;
    }
    // Chinese characters are unambiguous; otherwise trust the model, which reads
    // mixed Malay-English better. An unknown language keeps the guess.
    if (lang !== "zh" && reply.language in REPLIES) lang = reply.language;

    switch (reply.intent) {
      case "smalltalk": {
        const text = plainTypography(reply.answer).trim();
        return { outcome: "smalltalk", reply: text && text.length <= 300 ? text : REPLIES[lang].smalltalk, citations: [], ticket: null };
      }
      case "booking":
        // Moving or cancelling needs a person (we'd have to check who they are).
        if (reply.booking?.action === "change") {
          return { outcome: "handoff", reply: REPLIES[lang].bookingChange, citations: [], ticket: "requested_human" };
        }
        return {
          outcome: "booking",
          reply: REPLIES[lang].booking,
          citations: [],
          ticket: null,
          booking: bookingHint(reply.booking, input.today ?? new Date()),
        };
      case "human":
        return { outcome: "handoff", reply: REPLIES[lang].handoff, citations: [], ticket: "requested_human" };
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
  return { outcome: "not_confident", reply: REPLIES[lang].notConfident, citations: [], ticket: "not_confident" };
}
