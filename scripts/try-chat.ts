// npm run chat:try -- "How much is whitening?" "Do you sell toothbrushes?"
//
// Runs real questions through search + the chat model and prints what the
// assistant would say, which passages it used, and why. Nothing is saved.
// Use it to tune the prompt in src/lib/rag/prompt.ts (as in the
// "Server-side LLM JSON call" pattern's test-prompt script).
import { loadEnvConfig } from "@next/env";
import { getDb } from "../src/lib/db";
import { getJsonCompleter } from "../src/lib/llm/chat";
import { getEmbedder } from "../src/lib/llm/embeddings";
import { decideReply } from "../src/lib/rag/answer";
import { retrievePassages } from "../src/lib/rag/retrieve";

async function main() {
  loadEnvConfig(process.cwd(), true);
  const questions = process.argv.slice(2).filter((a) => a !== "--");
  if (!questions.length) {
    console.log('Usage: npm run chat:try -- "your question" ["another question"]');
    return;
  }
  const deps = { db: getDb(), embed: getEmbedder() };
  const completeJson = getJsonCompleter();

  for (const question of questions) {
    const started = Date.now();
    const passages = await retrievePassages(question, deps);
    const decision = await decideReply({ message: question, history: [], passages, completeJson });
    console.log(`\nQ: ${question}`);
    console.log(`   ${decision.outcome.toUpperCase()}${decision.ticket ? ` (ticket: ${decision.ticket})` : ""} in ${Date.now() - started} ms`);
    console.log(`   A: ${decision.reply}`);
    for (const c of decision.citations) {
      console.log(`   [${c.passage}] ${c.documentName}${c.page ? ` p.${c.page}` : ""}: "${c.quote}"`);
    }
    console.log(`   best search match: ${passages[0]?.similarity.toFixed(3) ?? "none"} (${passages[0]?.documentName ?? "-"})`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
