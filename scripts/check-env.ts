// npm run check:env          -> shows which features are configured (no values)
// npm run check:env -- --ping -> also sends one tiny request to the chat model
//                                and lists embedding models the provider offers
//
// It uses the same src/lib/env.ts as the app, so if this passes, the app reads
// your settings the same way. It never prints a key: only "ready" or "missing".
import { loadEnvConfig } from "@next/env";
import { EnvError, getEnv, summarizeEnv } from "../src/lib/env";
import { describeDatabase, getSql } from "../src/lib/db";
import { getChatModel } from "../src/lib/llm/client";
import { redactSecrets } from "../src/lib/redact";

async function main() {
  loadEnvConfig(process.cwd(), true); // loads .env.local the same way `next dev` does

  let env;
  try {
    env = getEnv();
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  console.log("\nEnvironment check");
  for (const [feature, status] of Object.entries(summarizeEnv(env))) {
    console.log(`  ${feature.padEnd(14)} ${status}`);
  }

  if (!process.argv.includes("--ping")) {
    console.log("\nAdd --ping to test the database and chat model with real requests.\n");
    return;
  }

  if (env.databaseUrl) {
    console.log(`\nConnecting to ${describeDatabase(env.databaseUrl)} ...`);
    try {
      const sql = getSql();
      const [info] = await sql`
        SELECT current_setting('server_version') AS version,
               (SELECT default_version FROM pg_available_extensions WHERE name = 'vector') AS available,
               (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS installed`;
      console.log(`  database works: PostgreSQL ${info.version}`);
      console.log(
        info.installed
          ? `  pgvector ${info.installed} installed`
          : info.available
            ? `  pgvector ${info.available} available, not installed yet (your first migration should run CREATE EXTENSION IF NOT EXISTS vector)`
            : "  pgvector is NOT available on this server",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`  database connection failed: ${redactSecrets(message, [env.databaseUrl])}`);
      process.exitCode = 1;
    }
  }

  if (!env.llm.ready) {
    console.error("\nCan't ping: the chat model isn't configured yet (see above).\n");
    process.exit(1);
  }

  const { client, models, provider, apiKey } = getChatModel();
  console.log(`\nPinging ${provider} with model ${models[0]} ...`);
  try {
    const started = Date.now();
    const reply = await client.chat.completions.create({
      model: models[0],
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
    });
    const content = reply.choices[0]?.message?.content?.trim() || "(empty reply)";
    console.log(`  chat model works: "${content.slice(0, 40)}" in ${Date.now() - started} ms`);
  } catch (error) {
    const status = (error as { status?: number }).status;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`  chat request failed (HTTP ${status ?? "?"}): ${redactSecrets(message, [apiKey])}`);
    process.exit(1);
  }

  // Helps us choose an embedding model in milestone 3. Not every provider
  // supports listing models through the OpenAI format, so failure here is fine.
  try {
    const ids: string[] = [];
    for await (const model of client.models.list()) ids.push(model.id);
    const embedding = ids.filter((id) => /embed/i.test(id));
    console.log(`  ${ids.length} models available; embedding models: ${embedding.join(", ") || "none"}\n`);
  } catch {
    console.log("  (this provider doesn't list models in the OpenAI format)\n");
  }
}

main();
