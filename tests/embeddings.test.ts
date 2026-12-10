import { describe, expect, it } from "vitest";
import { createEmbedder, fitDimensions, normalize, toVectorLiteral } from "@/lib/llm/embeddings";

/** Pretends to be the provider's API and records what it was sent. */
function fakeClient(makeVector: (text: string) => number[], options: { mergeInputs?: boolean } = {}) {
  const calls: Record<string, unknown>[] = [];
  const client = {
    embeddings: {
      create: async (body: { input: string[] } & Record<string, unknown>) => {
        calls.push(body);
        const inputs = options.mergeInputs ? [body.input.join(" ")] : body.input;
        return { data: inputs.map((t, index) => ({ index, embedding: makeVector(t), object: "embedding" })).reverse() };
      },
    },
  };
  return { client: client as never, calls };
}

describe("fitDimensions", () => {
  it("cuts a long (Gemini-style 3072) vector to the column size and rescales it to length 1", () => {
    const out = fitDimensions(new Array(3072).fill(0.5), 768);
    expect(out).toHaveLength(768);
    expect(Math.hypot(...out)).toBeCloseTo(1, 10);
  });

  it("refuses vectors that are too short or contain non-numbers", () => {
    expect(() => fitDimensions(new Array(384).fill(1), 768)).toThrow(/returned 384 numbers/);
    expect(() => fitDimensions([1, Number.NaN, 2], 2)).toThrow(/invalid/);
    expect(() => normalize([0, 0, 0])).toThrow(/all-zero/);
  });
});

describe("createEmbedder", () => {
  it("batches, keeps input order, and always asks for plain float numbers", async () => {
    const { client, calls } = fakeClient((t) => [t.length, 1, 1]);
    const embed = createEmbedder({ client, model: "m", dimensions: 3, sendDimensions: false, batchSize: 2 });
    const texts = ["a", "bb", "ccc", "dddd", "eeeee"];
    const vectors = await embed(texts);

    expect(calls).toHaveLength(3); // 2 + 2 + 1
    expect(calls.every((c) => c.encoding_format === "float" && !("dimensions" in c))).toBe(true);
    // The fake API answered in reverse order; results must still line up with inputs.
    const firstNumbers = vectors.map((v) => v[0] / v[1]);
    expect(firstNumbers.map(Math.round)).toEqual([1, 2, 3, 4, 5]);
  });

  it("sends `dimensions` only when asked to (OpenAI supports it)", async () => {
    const { client, calls } = fakeClient(() => [1, 2, 3]);
    await createEmbedder({ client, model: "m", dimensions: 3, sendDimensions: true })(["x"]);
    expect(calls[0].dimensions).toBe(3);
  });

  it("fails loudly if the model merges several inputs into one vector", async () => {
    const { client } = fakeClient(() => [1, 2, 3], { mergeInputs: true });
    const embed = createEmbedder({ client, model: "m", dimensions: 3, sendDimensions: false });
    await expect(embed(["one", "two"])).rejects.toThrow(/got 1 embeddings/);
  });

  it("wraps API failures without leaking provider details", async () => {
    const client = {
      embeddings: {
        create: async () => {
          throw Object.assign(new Error("Invalid key provided: AIza-very-secret"), { status: 401 });
        },
      },
    };
    const embed = createEmbedder({ client: client as never, model: "m", dimensions: 3, sendDimensions: false });
    await expect(embed(["x"])).rejects.toThrow(/^Embedding request failed \(HTTP 401\)\.$/);
  });
});

it("formats vectors the way pgvector expects", () => {
  expect(toVectorLiteral([0.5, -1, 2])).toBe("[0.5,-1,2]");
});
