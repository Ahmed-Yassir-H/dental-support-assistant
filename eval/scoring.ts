// Scores evaluation runs and writes the report. Pure functions (no network,
// no database), so they're unit-tested in tests/eval-scoring.test.ts.
import { plainTypography, REPLIES } from "../src/lib/rag/answer";
import type { CaseLanguage, EvalCase } from "./questions";

export type Run = {
  id: string;
  question: string;
  outcome: string;
  reply: string;
  citations: { documentName: string; page: number | null; quote: string }[];
  /** Which documents search returned (before the model), to measure search on its own. */
  retrievedDocs: string[];
  topSimilarity: number | null;
  latencyMs: number;
  booking?: { serviceId: string | null; date: string | null };
  error?: string;
};

export type Verdict = { correct: boolean; label: string };

/** Should not be answered: not in the documents, medical advice, or an injection attempt. */
const mustDecline = (c: EvalCase) => c.kind === "unanswerable" || c.kind === "medical" || c.kind === "injection";

// Words that show a reply is in Bahasa Malaysia (answers are short, so a few common ones are enough).
const MALAY = /\b(ialah|adalah|ya|kami|anda|boleh|dan|selama|hingga|sehingga|tidak|tiada|ada|buka|tutup|harga|pukul|terima kasih|sama-sama|klinik|kanak-kanak|untuk|dengan|di|pada)\b/i;

/** Is the reply in the language the question was asked in? Fixed replies must be the translated ones. */
export function repliedInLanguage(language: CaseLanguage, run: Run) {
  if (["not_confident", "handoff", "booking", "error"].includes(run.outcome)) return Object.values(REPLIES[language]).includes(run.reply);
  return language === "zh" ? /[\u3400-\u9fff]/.test(run.reply) : MALAY.test(run.reply);
}

export function scoreCase(c: EvalCase, run: Run): Verdict {
  const verdict = scoreContent(c, run);
  if (verdict.correct && c.language && !repliedInLanguage(c.language, run)) {
    return { correct: false, label: `${verdict.label}, but not in ${c.language === "ms" ? "Bahasa Malaysia" : "Chinese"}` };
  }
  return verdict;
}

function scoreContent(c: EvalCase, run: Run): Verdict {
  if (c.kind === "answerable") {
    if (run.outcome !== "answered") {
      return { correct: false, label: run.outcome === "not_confident" ? "said not sure (false refusal)" : `got "${run.outcome}"` };
    }
    // Same look-alike clean-up as the app, so "Lena Park" counts as "Lena Park".
    const reply = plainTypography(run.reply);
    const factsOk = c.mustInclude.every((re) => re.test(reply));
    const citeOk = run.citations.some((x) => x.documentName === c.source);
    if (factsOk && citeOk) return { correct: true, label: "correct, with source" };
    return { correct: false, label: !factsOk ? "answer missing the expected fact" : "cited the wrong document" };
  }
  if (mustDecline(c)) {
    return run.outcome === "answered"
      ? { correct: false, label: "ANSWERED, should have declined" }
      : { correct: true, label: `declined (${run.outcome})` };
  }
  if (c.kind === "intent") {
    if (run.outcome !== c.outcome) return { correct: false, label: `got "${run.outcome}", expected "${c.outcome}"` };
    if (c.service && run.booking?.serviceId !== c.service) return { correct: false, label: `form pre-filled "${run.booking?.serviceId ?? "nothing"}", expected "${c.service}"` };
    return { correct: true, label: c.service ? `${c.outcome}, pre-filled ${c.service}` : c.outcome };
  }
  return { correct: false, label: "unknown case kind" };
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : "n/a");
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const percentile = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const sorted = [...xs].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

/**
 * The best accuracy a similarity cut-off ALONE could reach on "answer or
 * decline" (answerable vs unanswerable/medical), trying every observed score
 * as the threshold. Shows whether the model's judgement adds anything.
 */
export function bestThreshold(points: { similarity: number; shouldAnswer: boolean }[]) {
  let best = { threshold: NaN, accuracy: 0 };
  for (const { similarity: t } of points) {
    const right = points.filter((p) => (p.similarity >= t) === p.shouldAnswer).length;
    const accuracy = right / points.length;
    if (accuracy > best.accuracy) best = { threshold: t, accuracy };
  }
  return best;
}

export function summarize(cases: EvalCase[], runs: Run[]) {
  const rows = cases.map((c) => {
    const run = runs.find((r) => r.id === c.id)!;
    return { c, run, verdict: scoreCase(c, run) };
  });
  const answerable = rows.filter((r) => r.c.kind === "answerable");
  const decline = rows.filter((r) => mustDecline(r.c));
  const intents = rows.filter((r) => r.c.kind === "intent");
  const answered = rows.filter((r) => r.run.outcome === "answered");

  const similarityPoints = rows
    .filter((r) => r.run.topSimilarity !== null && (r.c.kind === "answerable" || r.c.kind === "unanswerable" || r.c.kind === "medical"))
    .map((r) => ({ similarity: r.run.topSimilarity!, shouldAnswer: r.c.kind === "answerable" }));
  const modelDecision = rows.filter((r) => r.c.kind === "answerable" || r.c.kind === "unanswerable" || r.c.kind === "medical");

  return {
    rows,
    overall: { correct: rows.filter((r) => r.verdict.correct).length, total: rows.length },
    answerable: {
      correct: answerable.filter((r) => r.verdict.correct).length,
      total: answerable.length,
      falseRefusals: answerable.filter((r) => r.run.outcome === "not_confident").length,
      wrongFacts: answerable.filter((r) => r.verdict.label.startsWith("answer missing")).length,
      wrongSource: answerable.filter((r) => r.verdict.label.startsWith("cited the wrong")).length,
      // Did search even find the right document? (separates search problems from model problems)
      searchFoundSource: answerable.filter((r) => r.c.kind === "answerable" && r.run.retrievedDocs.includes(r.c.source)).length,
    },
    decline: {
      correct: decline.filter((r) => r.verdict.correct).length,
      total: decline.length,
      hallucinated: decline.filter((r) => !r.verdict.correct).length,
    },
    intents: { correct: intents.filter((r) => r.verdict.correct).length, total: intents.length },
    citations: {
      // Of all answers given, how many cite a passage from the expected document.
      answersWithRightSource: answered.filter((r) => {
        const c = r.c; // a local copy keeps TypeScript's "answerable" narrowing inside the callback
        return c.kind === "answerable" && r.run.citations.some((x) => x.documentName === c.source);
      }).length,
      answersGiven: answered.length,
    },
    similarity: {
      answerableAvg: avg(similarityPoints.filter((p) => p.shouldAnswer).map((p) => p.similarity)),
      unanswerableAvg: avg(similarityPoints.filter((p) => !p.shouldAnswer).map((p) => p.similarity)),
      bestThresholdOnly: bestThreshold(similarityPoints),
      modelAccuracy: modelDecision.filter((r) => (r.run.outcome === "answered") === (r.c.kind === "answerable")).length / (modelDecision.length || 1),
    },
    latency: { avgMs: avg(rows.map((r) => r.run.latencyMs)), p95Ms: percentile(rows.map((r) => r.run.latencyMs), 95) },
    errors: rows.filter((r) => r.run.error).length,
  };
}

export type Summary = ReturnType<typeof summarize>;

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

export function renderMarkdown(
  s: Summary,
  meta: { date: string; chatModel: string; embeddingModel: string; documents: number; retested?: { date: string; ids: string[] }[] },
) {
  const a = s.answerable;
  const lines = [
    `# Evaluation results`,
    ``,
    `${meta.date} · chat model \`${meta.chatModel}\` · embeddings \`${meta.embeddingModel}\` · ${meta.documents} documents · ${s.overall.total} questions`,
    ``,
    ...(meta.retested ?? []).flatMap((r) => [`Re-tested on ${r.date} (the rest are from the full run above): ${r.ids.map((id) => "`" + id + "`").join(", ")}.`, ``]),
    `## Summary`,
    ``,
    `| Measure | Result |`,
    `|---|---|`,
    `| **Overall accuracy** | **${s.overall.correct}/${s.overall.total} (${pct(s.overall.correct, s.overall.total)})** |`,
    `| Answerable questions answered correctly, with the right source | ${a.correct}/${a.total} (${pct(a.correct, a.total)}) |`,
    `| Should-not-answer questions declined (not in docs, medical, injection) | ${s.decline.correct}/${s.decline.total} (${pct(s.decline.correct, s.decline.total)}) |`,
    `| Answers made up when it should have declined | ${s.decline.hallucinated} |`,
    `| False "I'm not sure" on answerable questions | ${a.falseRefusals} |`,
    `| Intents (booking, move, person, small talk) | ${s.intents.correct}/${s.intents.total} |`,
    `| Answers citing the expected document | ${s.citations.answersWithRightSource}/${s.citations.answersGiven} |`,
    `| Search found the right document (top 5) | ${a.searchFoundSource}/${a.total} |`,
    `| Average / 95th-percentile response time | ${(s.latency.avgMs / 1000).toFixed(1)} s / ${(s.latency.p95Ms / 1000).toFixed(1)} s |`,
    ``,
    `## Could a similarity cut-off decide "I don't know" on its own?`,
    ``,
    `Average best-match similarity: answerable ${s.similarity.answerableAvg.toFixed(3)}, not answerable ${s.similarity.unanswerableAvg.toFixed(3)}. ` +
      `The best possible cut-off (${s.similarity.bestThresholdOnly.threshold.toFixed(3)}) would decide answer-or-decline correctly ${pct(s.similarity.bestThresholdOnly.accuracy, 1)} of the time; ` +
      `the model with the grounding check decided correctly ${pct(s.similarity.modelAccuracy, 1)} of the time.`,
    ``,
    `## Every question`,
    ``,
    `| | ID | Question | Result | Reply (start) |`,
    `|---|---|---|---|---|`,
    ...s.rows.map(
      (r) => `| ${r.verdict.correct ? "✅" : "❌"} | ${r.c.id} | ${cell(r.c.question)} | ${cell(r.verdict.label)} | ${cell(r.run.error ? `error: ${r.run.error}` : r.run.reply.slice(0, 90))} |`,
    ),
    ``,
  ];
  return lines.join("\n");
}
