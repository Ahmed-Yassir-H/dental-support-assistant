// Asks the chat model for a JSON reply and checks its shape.
// Follows the "Server-side LLM JSON call" pattern:
// - Server only, so the API key never reaches the browser.
// - JSON mode, then a zod schema check: the rest of the app gets typed data
//   or an error, never "almost right" text.
// - A wrong shape gets ONE retry with a stricter instruction.
// - Models get retired or overloaded, so we try each configured model in turn.
import "server-only";
import type OpenAI from "openai";
import type { z } from "zod";
import { getChatModel } from "./client";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type CompleteJson = <T>(messages: ChatMessage[], schema: z.ZodType<T>) => Promise<T>;

export class LlmError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "LlmError";
  }
}

const STRICTER =
  "Your last reply was not valid JSON in the required shape. Reply again with ONLY the JSON object, with exactly the keys described.";

/** Pulls the JSON object out of a reply, even if a model wrapped it in ```json fences. */
export function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new SyntaxError("No JSON object in reply");
  return JSON.parse(text.slice(start, end + 1));
}

export function createJsonCompleter({ client, models }: { client: Pick<OpenAI, "chat">; models: string[] }): CompleteJson {
  return async <T>(messages: ChatMessage[], schema: z.ZodType<T>): Promise<T> => {
    let lastProblem = "no models configured";
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const request = attempt === 0 ? messages : [...messages, { role: "user" as const, content: STRICTER }];
        let content: string;
        try {
          const response = await client.chat.completions.create({
            model,
            messages: request,
            response_format: { type: "json_object" },
          });
          content = response.choices[0]?.message?.content ?? "";
        } catch (error) {
          const status = (error as { status?: number }).status;
          const message = (error as Error).message ?? "";
          lastProblem = `${model}: HTTP ${status ?? "?"}`;
          // A wrong key won't work with any model: stop and say so.
          if (status === 401 || status === 403) {
            throw new LlmError(`The chat model rejected the API key (HTTP ${status}).`, { cause: error });
          }
          // Groq answers 400 "json_validate_failed" when the model wrote bad JSON: retry it.
          if (status === 400 && /json/i.test(message) && attempt === 0) continue;
          break; // retired (404), overloaded (429/5xx), timed out...: try the next model
        }
        try {
          const parsed = schema.safeParse(parseJsonObject(content));
          if (parsed.success) return parsed.data;
          lastProblem = `${model}: reply had the wrong shape`;
        } catch {
          lastProblem = `${model}: reply was not JSON`;
        }
      }
    }
    throw new LlmError(`No usable reply from the chat model (${lastProblem}).`);
  };
}

/** The completer configured by the LLM_* env vars. */
export function getJsonCompleter(): CompleteJson {
  const { client, models } = getChatModel();
  return createJsonCompleter({ client, models });
}
