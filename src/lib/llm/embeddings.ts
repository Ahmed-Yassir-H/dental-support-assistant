// Turns text into embeddings: lists of numbers that describe meaning, so that
// "teeth whitening" and "bleaching" end up close together.
//
// Provider-specific traps this handles:
// - The OpenAI SDK asks for base64-encoded vectors by default. Not every
//   OpenAI-compatible provider supports that, so we always ask for "float".
// - Gemini's gemini-embedding-001 returns 3072 numbers by default, and its
//   OpenAI-compatible endpoint doesn't document a way to ask for fewer. These
//   models are trained so the first N numbers still work on their own
//   ("Matryoshka" embeddings), so we cut to EMBEDDING_DIMENSIONS and rescale
//   to length 1, which Google's docs say you must do yourself.
// - Some models merge a list of inputs into ONE vector. We check that we got
//   exactly one vector per input, or chunks would get the wrong embeddings.
import "server-only";
import type OpenAI from "openai";
import { getEmbeddingModel } from "./client";

export type EmbedFn = (texts: string[]) => Promise<number[][]>;

export class EmbeddingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EmbeddingError";
  }
}

/** Scales a vector to length 1, so only its direction (meaning) counts. */
export function normalize(vector: number[]) {
  const length = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
  if (!length) throw new EmbeddingError("The model returned an all-zero embedding.");
  return vector.map((x) => x / length);
}

/** Cuts a longer embedding down to the size the database column expects. */
export function fitDimensions(vector: number[], dimensions: number) {
  if (!Array.isArray(vector) || !vector.every(Number.isFinite)) {
    throw new EmbeddingError("The model returned an invalid embedding.");
  }
  if (vector.length < dimensions) {
    throw new EmbeddingError(
      `The embedding model returned ${vector.length} numbers but EMBEDDING_DIMENSIONS is ${dimensions}. ` +
        "Pick a model that outputs at least that many.",
    );
  }
  return normalize(vector.slice(0, dimensions));
}

/** pgvector's text format: "[0.1,0.2,...]". */
export const toVectorLiteral = (vector: number[]) => `[${vector.join(",")}]`;

type EmbedderOptions = {
  client: Pick<OpenAI, "embeddings">;
  model: string;
  dimensions: number;
  /** Only OpenAI documents the `dimensions` request option; others get cut locally. */
  sendDimensions: boolean;
  batchSize?: number;
};

export function createEmbedder({ client, model, dimensions, sendDimensions, batchSize = 32 }: EmbedderOptions): EmbedFn {
  return async (texts) => {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += batchSize) {
      const batch = texts.slice(start, start + batchSize);
      let response;
      try {
        response = await client.embeddings.create({
          model,
          input: batch,
          encoding_format: "float",
          ...(sendDimensions ? { dimensions } : {}),
        });
      } catch (error) {
        const status = (error as { status?: number }).status;
        throw new EmbeddingError(`Embedding request failed${status ? ` (HTTP ${status})` : ""}.`, { cause: error });
      }
      const data = [...response.data].sort((a, b) => a.index - b.index);
      if (data.length !== batch.length) {
        throw new EmbeddingError(
          `Sent ${batch.length} texts but got ${data.length} embeddings. This model may merge inputs; use one that returns one embedding per text.`,
        );
      }
      for (const item of data) vectors.push(fitDimensions(item.embedding as number[], dimensions));
    }
    return vectors;
  };
}

/** The embedder configured by the EMBEDDING_* env vars. */
export function getEmbedder(): EmbedFn {
  const { client, model, dimensions, provider } = getEmbeddingModel();
  return createEmbedder({ client, model, dimensions, sendDimensions: provider === "openai" });
}
