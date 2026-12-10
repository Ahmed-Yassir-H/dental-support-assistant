// Builds API clients for the chat model and the embedding model from env vars.
//
// We use the official `openai` package, but point it at whichever provider the
// env vars name (Groq by default). We only use Chat Completions and Embeddings,
// the two endpoints that Groq, OpenAI, Gemini and Anthropic all offer in the
// OpenAI format. Server-only, so the key never reaches the browser.
import "server-only";
import OpenAI from "openai";
import { getEnv, requireFeature } from "@/lib/env";

export function getChatModel() {
  const llm = requireFeature(getEnv().llm, "Chat model");
  return {
    // apiKey is always passed explicitly, so the SDK never falls back to
    // reading OPENAI_API_KEY on its own.
    client: new OpenAI({ baseURL: llm.baseURL, apiKey: llm.apiKey, maxRetries: 1, timeout: 30_000 }),
    // Models get retired: try these in order (see the "Server-side LLM JSON call" pattern).
    models: [llm.model, ...llm.fallbackModels],
    provider: llm.provider,
    apiKey: llm.apiKey,
  };
}

export function getEmbeddingModel() {
  const emb = requireFeature(getEnv().embeddings, "Embeddings");
  return {
    // Free tiers rate-limit bursts (HTTP 429); the SDK waits and retries.
    client: new OpenAI({ baseURL: emb.baseURL, apiKey: emb.apiKey, maxRetries: 4, timeout: 30_000 }),
    model: emb.model,
    dimensions: emb.dimensions,
    provider: emb.provider,
    apiKey: emb.apiKey,
  };
}
