import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createJsonCompleter, LlmError, parseJsonObject } from "@/lib/llm/chat";

const Shape = z.object({ answer: z.string() });

/** A fake chat API that plays back scripted results and records the calls. */
function fakeClient(script: (string | { status: number; message?: string })[]) {
  const calls: { model: string; messages: unknown[] }[] = [];
  const client = {
    chat: {
      completions: {
        create: async (body: { model: string; messages: unknown[] }) => {
          calls.push(body);
          const next = script.shift();
          if (next === undefined) throw new Error("script ran out");
          if (typeof next === "string") return { choices: [{ message: { content: next } }] };
          throw Object.assign(new Error(next.message ?? `HTTP ${next.status}`), { status: next.status });
        },
      },
    },
  };
  return { client: client as never, calls };
}

describe("createJsonCompleter", () => {
  it("returns typed data from a valid reply", async () => {
    const { client } = fakeClient(['{"answer":"$350"}']);
    expect(await createJsonCompleter({ client, models: ["a"] })([], Shape)).toEqual({ answer: "$350" });
  });

  it("retries once with a stricter instruction when the shape is wrong", async () => {
    const { client, calls } = fakeClient(['{"reply":"wrong key"}', '{"answer":"ok"}']);
    expect(await createJsonCompleter({ client, models: ["a"] })([{ role: "user", content: "q" }], Shape)).toEqual({ answer: "ok" });
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1].messages)).toContain("ONLY the JSON object");
  });

  it("moves to the next model when one is retired or overloaded", async () => {
    const { client, calls } = fakeClient([{ status: 404 }, { status: 429 }, '{"answer":"from c"}']);
    const result = await createJsonCompleter({ client, models: ["a", "b", "c"] })([], Shape);
    expect(result).toEqual({ answer: "from c" });
    expect(calls.map((c) => c.model)).toEqual(["a", "b", "c"]);
  });

  it("retries Groq's json_validate_failed on the same model", async () => {
    const { client, calls } = fakeClient([{ status: 400, message: "json_validate_failed" }, '{"answer":"ok"}']);
    await createJsonCompleter({ client, models: ["a", "b"] })([], Shape);
    expect(calls.map((c) => c.model)).toEqual(["a", "a"]);
  });

  it("stops at once on a rejected API key", async () => {
    const { client, calls } = fakeClient([{ status: 401 }]);
    await expect(createJsonCompleter({ client, models: ["a", "b"] })([], Shape)).rejects.toThrow(LlmError);
    expect(calls).toHaveLength(1);
  });

  it("gives up with an LlmError when nothing usable comes back", async () => {
    const { client } = fakeClient(["not json", "still not json"]);
    await expect(createJsonCompleter({ client, models: ["a"] })([], Shape)).rejects.toThrow(/not JSON/);
  });
});

it("parseJsonObject reads JSON wrapped in a code fence", () => {
  expect(parseJsonObject('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  expect(() => parseJsonObject("no braces")).toThrow();
});
