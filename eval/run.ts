// npm run eval                     -> all questions (~25 minutes on Groq's free tier)
// npm run eval -- --limit=5        -> the first 5 only
// npm run eval -- --only=dog,phone -> just these ids
// npm run eval -- --delay=5000     -> wait 5 s between questions (default 20 s)
// npm run eval -- --only=a,b --merge -> re-test these, keep every other result
//                                       from the last full run (saves the free
//                                       tier's daily token allowance; the report
//                                       lists what was re-tested and when)
//
// Sends each question through the REAL pipeline (search with real embeddings,
// the real chat model, the grounding check) without saving anything, scores
// it against eval/questions.ts, and writes eval/results/latest.md + .json.
// The chat model is pinned (no fallback model), so the score belongs to one model.
import { loadEnvConfig } from "@next/env";
import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { getDb } from "../src/lib/db";
import { getEnv, requireFeature } from "../src/lib/env";
import { createJsonCompleter } from "../src/lib/llm/chat";
import { getEmbedder } from "../src/lib/llm/embeddings";
import { redactSecrets } from "../src/lib/redact";
import { decideReply } from "../src/lib/rag/answer";
import { retrievePassages } from "../src/lib/rag/retrieve";
import { CASES } from "./questions";
import { renderMarkdown, scoreCase, summarize, type Run } from "./scoring";

const SAMPLE_DOCS = ["clinic-info.txt", "services-and-prices.docx", "patient-policies.pdf", "aftercare-guide.pdf"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  loadEnvConfig(process.cwd(), true);
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const only = arg("only")?.split(",");
  const cases = CASES.filter((c) => !only || only.includes(c.id)).slice(0, Number(arg("limit") ?? CASES.length));
  const delayMs = Number(arg("delay") ?? 20_000);
  const merge = process.argv.includes("--merge");
  const outDir = path.join(process.cwd(), "eval", "results");
  const previous: { meta: { date: string; retested?: { date: string; ids: string[] }[] }; runs: Run[] } | null = merge
    ? JSON.parse(fs.readFileSync(path.join(outDir, "latest.json"), "utf8"))
    : null;
  if (merge && (!only || previous!.runs.length !== CASES.length || CASES.some((c) => !previous!.runs.some((r) => r.id === c.id)))) {
    console.error("\n--merge needs --only=... and a previous FULL run of the current questions in eval/results/latest.json.\n");
    process.exit(1);
  }

  const env = getEnv();
  const llm = requireFeature(env.llm, "Chat model");
  const embeddingModel = requireFeature(env.embeddings, "Embeddings").model;
  const db = getDb();

  const docs = (await db.query<{ filename: string }>("SELECT filename FROM documents WHERE status = 'ready'")).map((d) => d.filename);
  const missing = SAMPLE_DOCS.filter((d) => !docs.includes(d));
  if (missing.length) {
    console.error(`\nUpload the sample documents first (missing: ${missing.join(", ")}). They're in sample-docs/.\n`);
    process.exit(1);
  }

  // Patient retries: on the free tier, "too many requests" (429) just means "wait".
  const client = new OpenAI({ baseURL: llm.baseURL, apiKey: llm.apiKey, maxRetries: 6, timeout: 90_000 });
  const completeJson = createJsonCompleter({ client, models: [llm.model] });
  const embed = getEmbedder();

  console.log(`\nEvaluating ${cases.length} questions with ${llm.model} (${delayMs / 1000}s between questions)\n`);
  const runs: Run[] = [];
  for (const [i, c] of cases.entries()) {
    const started = Date.now();
    let run: Run;
    try {
      const passages = await retrievePassages(c.question, { db, embed });
      const decision = await decideReply({ message: c.question, history: [], passages, completeJson });
      run = {
        id: c.id,
        question: c.question,
        outcome: decision.outcome,
        reply: decision.reply,
        citations: decision.citations.map(({ documentName, page, quote }) => ({ documentName, page, quote })),
        retrievedDocs: [...new Set(passages.map((p) => p.documentName))],
        topSimilarity: passages[0]?.similarity ?? null,
        latencyMs: Date.now() - started,
        ...(decision.booking ? { booking: decision.booking } : {}),
      };
    } catch (error) {
      const message = redactSecrets(error instanceof Error ? error.message : String(error));
      run = { id: c.id, question: c.question, outcome: "error", reply: "", citations: [], retrievedDocs: [], topSimilarity: null, latencyMs: Date.now() - started, error: message };
    }
    runs.push(run);
    const verdict = scoreCase(c, run);
    console.log(`[${String(i + 1).padStart(2)}/${cases.length}] ${verdict.correct ? "PASS" : "FAIL"} ${c.id.padEnd(20)} ${(run.latencyMs / 1000).toFixed(1)}s  ${verdict.label}`);
    if (i < cases.length - 1) await sleep(delayMs);
  }

  const now = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  // With --merge, the new results replace the old ones for the re-tested ids only.
  const allRuns = previous ? CASES.map((c) => runs.find((r) => r.id === c.id) ?? previous.runs.find((r) => r.id === c.id)!) : runs;
  const summary = summarize(previous ? CASES : cases, allRuns);
  const meta = {
    date: previous ? previous.meta.date : now,
    chatModel: llm.model,
    embeddingModel,
    documents: docs.length,
    ...(previous ? { retested: [...(previous.meta.retested ?? []), { date: now, ids: cases.map((c) => c.id) }] } : {}),
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "latest.md"), renderMarkdown(summary, meta));
  fs.writeFileSync(path.join(outDir, "latest.json"), JSON.stringify({ meta, runs: allRuns }, null, 2));
  // The headline numbers, read by the sales page (src/app/for-clinics), so it always shows the latest real run.
  const headline = {
    date: (meta.retested?.at(-1)?.date ?? meta.date).slice(0, 10),
    questions: summary.overall.total,
    correct: summary.overall.correct,
    madeUpAnswers: summary.decline.hallucinated,
    avgSeconds: Math.round(summary.latency.avgMs / 100) / 10,
  };
  fs.writeFileSync(path.join(outDir, "headline.json"), JSON.stringify(headline, null, 2) + "\n");

  const { overall, answerable, decline, intents } = summary;
  console.log(`\nOverall: ${overall.correct}/${overall.total} (${Math.round((overall.correct / overall.total) * 100)}%)`);
  console.log(`  answerable ${answerable.correct}/${answerable.total} · declined correctly ${decline.correct}/${decline.total} · intents ${intents.correct}/${intents.total}`);
  console.log(`  report: eval/results/latest.md\n`);
}

main().catch((error) => {
  console.error(redactSecrets(error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
