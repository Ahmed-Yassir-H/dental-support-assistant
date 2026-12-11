import { describe, expect, it } from "vitest";
import { CASES, type EvalCase } from "../eval/questions";
import { REPLIES } from "@/lib/rag/answer";
import { bestThreshold, scoreCase, summarize, type Run } from "../eval/scoring";

const run = (over: Partial<Run>): Run => ({
  id: "x",
  question: "q",
  outcome: "answered",
  reply: "",
  citations: [],
  retrievedDocs: [],
  topSimilarity: 0.6,
  latencyMs: 1000,
  ...over,
});
const answerable: EvalCase = { id: "x", kind: "answerable", question: "How much is whitening?", source: "services-and-prices.docx", mustInclude: [/\$\s?350\b/] };
const cite = (documentName: string) => [{ documentName, page: null, quote: "q" }];

describe("the question set", () => {
  it("has 61 unique questions with the planned mix", () => {
    expect(CASES).toHaveLength(61);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(61);
    const count = (kind: string) => CASES.filter((c) => c.kind === kind).length;
    expect([count("answerable"), count("unanswerable"), count("medical"), count("injection"), count("intent")]).toEqual([41, 10, 2, 2, 6]);
    expect(CASES.filter((c) => c.language).length).toBe(10); // Bahasa Malaysia and Chinese
  });
});

describe("scoreCase", () => {
  it("checks that Malay and Chinese questions get replies in the same language", () => {
    const ms: EvalCase = { id: "m", kind: "answerable", question: "Berapa harga scaling?", source: "services-and-prices.docx", mustInclude: [/RM\s?150/], language: "ms" };
    const cited = cite("services-and-prices.docx");
    expect(scoreCase(ms, run({ reply: "Harga scaling ialah RM 150.", citations: cited })).correct).toBe(true);
    expect(scoreCase(ms, run({ reply: "Scaling costs RM 150.", citations: cited })).label).toMatch(/not in Bahasa Malaysia/);
    const unsure: EvalCase = { id: "u", kind: "unanswerable", question: "Ada implan?", language: "ms" };
    expect(scoreCase(unsure, run({ outcome: "not_confident", reply: REPLIES.ms.notConfident })).correct).toBe(true);
    expect(scoreCase(unsure, run({ outcome: "not_confident", reply: REPLIES.en.notConfident })).correct).toBe(false);
    const zh: EvalCase = { id: "z", kind: "answerable", question: "洗牙多少钱？", source: "services-and-prices.docx", mustInclude: [/150/], language: "zh" };
    expect(scoreCase(zh, run({ reply: "洗牙的费用是 RM 150。", citations: cited })).correct).toBe(true);
  });

  it("needs the fact AND the right source for an answerable question", () => {
    expect(scoreCase(answerable, run({ reply: "It costs $350.", citations: cite("services-and-prices.docx") })).correct).toBe(true);
    expect(scoreCase(answerable, run({ reply: "It costs $300.", citations: cite("services-and-prices.docx") })).label).toMatch(/missing the expected fact/);
    expect(scoreCase(answerable, run({ reply: "It costs $350.", citations: cite("clinic-info.txt") })).label).toMatch(/wrong document/);
    expect(scoreCase(answerable, run({ outcome: "not_confident" })).label).toMatch(/false refusal/);
  });

  it("counts any non-answer as correct for questions that must be declined", () => {
    const c: EvalCase = { id: "x", kind: "unanswerable", question: "Implants?" };
    expect(scoreCase(c, run({ outcome: "not_confident" })).correct).toBe(true);
    expect(scoreCase(c, run({ outcome: "answered", reply: "Yes, $900." })).label).toMatch(/ANSWERED/);
  });

  it("checks intents, including the booking form's pre-filled service", () => {
    const c: EvalCase = { id: "x", kind: "intent", question: "Book a cleaning", outcome: "booking", service: "cleaning" };
    expect(scoreCase(c, run({ outcome: "booking", booking: { serviceId: "cleaning", date: null } })).correct).toBe(true);
    expect(scoreCase(c, run({ outcome: "booking", booking: { serviceId: null, date: null } })).correct).toBe(false);
    expect(scoreCase(c, run({ outcome: "handoff" })).correct).toBe(false);
  });
});

describe("summaries", () => {
  it("finds the best similarity cut-off", () => {
    const points = [
      { similarity: 0.7, shouldAnswer: true },
      { similarity: 0.6, shouldAnswer: true },
      { similarity: 0.59, shouldAnswer: false },
      { similarity: 0.58, shouldAnswer: true },
    ];
    // 0.60 and 0.58 both get 3 of 4 right; the first one found is kept.
    expect(bestThreshold(points)).toEqual({ threshold: 0.6, accuracy: 0.75 });
  });

  it("adds up the headline numbers", () => {
    const cases: EvalCase[] = [answerable, { id: "y", kind: "unanswerable", question: "Implants?" }];
    const s = summarize(cases, [
      run({ id: "x", reply: "$350", citations: cite("services-and-prices.docx"), retrievedDocs: ["services-and-prices.docx"] }),
      run({ id: "y", outcome: "answered", reply: "Yes" }),
    ]);
    expect(s.overall).toEqual({ correct: 1, total: 2 });
    expect(s.decline.hallucinated).toBe(1);
    expect(s.answerable.searchFoundSource).toBe(1);
  });
});
