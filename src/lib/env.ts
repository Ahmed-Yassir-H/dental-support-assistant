// Reads and checks every environment variable the server uses, in one place.
//
// - `server-only` makes the build fail if a browser component imports this
//   file, so secrets can never end up in the JavaScript sent to visitors.
// - Nothing here prints or returns secret values in error messages; problems
//   name the variable, never its contents.
import "server-only";
import { z } from "zod";

/**
 * Every model provider we support speaks the OpenAI API format. A preset says
 * where the provider's API lives and which variable holds its key, so moving
 * from Groq to OpenAI, Gemini or Claude only means changing env vars.
 */
export const PROVIDERS = {
  groq: { baseURL: "https://api.groq.com/openai/v1", keyVar: "GROQ_API_KEY" },
  openai: { baseURL: "https://api.openai.com/v1", keyVar: "OPENAI_API_KEY" },
  gemini: {
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    keyVar: "GEMINI_API_KEY",
  },
  anthropic: { baseURL: "https://api.anthropic.com/v1/", keyVar: "ANTHROPIC_API_KEY" },
} as const;

const PROVIDER_NAMES = ["groq", "openai", "gemini", "anthropic", "custom"] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];

/** The value used in .env.example. It counts as "not set", never as a real key. */
export const PLACEHOLDER = "replace-me";

/** Empty strings and the placeholder both mean "not set". */
function clean(value: unknown) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" || trimmed === PLACEHOLDER ? undefined : trimmed;
}
const text = () => z.preprocess(clean, z.string().optional());
const secret = () =>
  z.preprocess(clean, z.string().min(32, "must be at least 32 characters").optional());

const EnvSchema = z.object({
  APP_URL: z.preprocess(clean, z.url().default("http://localhost:3000")),
  DATABASE_URL: z.preprocess(
    clean,
    z
      .string()
      .regex(/^postgres(ql)?:\/\//, "must start with postgres:// or postgresql://")
      .optional(),
  ),

  LLM_PROVIDER: z.preprocess(clean, z.enum(PROVIDER_NAMES).default("groq")),
  LLM_BASE_URL: z.preprocess(clean, z.url().optional()),
  LLM_MODEL: text(),
  LLM_FALLBACK_MODELS: text(),
  LLM_API_KEY: text(),

  EMBEDDING_PROVIDER: z.preprocess(clean, z.enum(PROVIDER_NAMES).optional()),
  EMBEDDING_BASE_URL: z.preprocess(clean, z.url().optional()),
  EMBEDDING_MODEL: text(),
  EMBEDDING_API_KEY: text(),
  // Fixed by the database column type vector(N). pgvector can index up to 2000.
  EMBEDDING_DIMENSIONS: z.preprocess(
    clean,
    z.coerce.number().int().min(64).max(2000).default(768),
  ),

  GROQ_API_KEY: text(),
  OPENAI_API_KEY: text(),
  GEMINI_API_KEY: text(),
  ANTHROPIC_API_KEY: text(),

  AUTH_SECRET: secret(),
  MFA_ENCRYPTION_KEY: secret(),

  NEXT_PUBLIC_TURNSTILE_SITE_KEY: text(),
  TURNSTILE_SECRET: text(),
  TURNSTILE_HOSTNAMES: text(),
});
type RawEnv = z.infer<typeof EnvSchema>;

/** A feature is either ready to use, or a list of what is missing or wrong. */
export type Feature<T> = { ready: true; config: T } | { ready: false; problems: string[] };

export type ModelEndpoint = {
  provider: ProviderName;
  baseURL: string;
  apiKey: string;
  model: string;
};

export type ServerEnv = {
  appUrl: string;
  databaseUrl?: string;
  llm: Feature<ModelEndpoint & { fallbackModels: string[] }>;
  embeddings: Feature<ModelEndpoint & { dimensions: number }>;
  authSecret?: string;
  mfaEncryptionKey?: string;
  turnstile: { siteKey?: string; secret?: string; hostnames: string[] };
};

/** Thrown when a variable is set but has the wrong format. Lists names only. */
export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment variables:\n- ${problems.join("\n- ")}`);
    this.name = "EnvError";
  }
}

const csv = (value?: string) =>
  (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const isLocalHost = (host: string) =>
  host === "localhost" || host === "127.0.0.1" || host === "[::1]";

/**
 * Works out where to send requests and which key to use, for either the chat
 * model ("LLM") or the embedding model ("EMBEDDING").
 */
function resolveEndpoint(
  kind: "LLM" | "EMBEDDING",
  raw: RawEnv,
  provider: ProviderName | undefined,
  baseUrlOverride: string | undefined,
  model: string | undefined,
  customKey: string | undefined,
): Feature<ModelEndpoint> {
  const problems: string[] = [];
  if (!provider) return { ready: false, problems: [`${kind}_PROVIDER is not set`] };
  if (!model) problems.push(`${kind}_MODEL is not set`);

  let baseURL: string | undefined;
  let apiKey: string | undefined;

  if (provider === "custom") {
    baseURL = baseUrlOverride;
    apiKey = customKey;
    if (!baseURL) problems.push(`${kind}_BASE_URL is required when ${kind}_PROVIDER=custom`);
    if (!apiKey) problems.push(`${kind}_API_KEY is required when ${kind}_PROVIDER=custom`);
  } else {
    const preset = PROVIDERS[provider];
    baseURL = baseUrlOverride ?? preset.baseURL;
    apiKey = raw[preset.keyVar];
    if (!apiKey) problems.push(`${preset.keyVar} is not set`);
    // A key must only ever go to the company that issued it. If the URL points
    // somewhere else, refuse instead of sending (say) an OpenAI key to Groq.
    const expectedHost = new URL(preset.baseURL).host;
    const actualHost = new URL(baseURL).host;
    if (actualHost !== expectedHost) {
      problems.push(
        `${kind}_BASE_URL host is ${actualHost}, but ${kind}_PROVIDER=${provider} expects ${expectedHost}. ` +
          `Use ${kind}_PROVIDER=custom for a proxy or gateway.`,
      );
    }
  }

  // Never send a key over plain http, except to a model running on this machine.
  if (baseURL) {
    const url = new URL(baseURL);
    if (url.protocol !== "https:" && !isLocalHost(url.hostname)) {
      problems.push(`${kind}_BASE_URL must use https:// (keys must not travel unencrypted)`);
    }
  }

  if (problems.length || !baseURL || !apiKey || !model) return { ready: false, problems };
  return { ready: true, config: { provider, baseURL, apiKey, model } };
}

/**
 * Pure function: takes a bag of variables (normally process.env) and returns
 * typed settings. Tests call this directly with fake values.
 */
export function parseEnv(source: Record<string, string | undefined>): ServerEnv {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new EnvError(
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    );
  }
  const raw = parsed.data;

  const llmEndpoint = resolveEndpoint(
    "LLM",
    raw,
    raw.LLM_PROVIDER,
    raw.LLM_BASE_URL,
    raw.LLM_MODEL,
    raw.LLM_API_KEY,
  );

  let embeddingEndpoint = resolveEndpoint(
    "EMBEDDING",
    raw,
    raw.EMBEDDING_PROVIDER,
    raw.EMBEDDING_BASE_URL,
    raw.EMBEDDING_MODEL,
    raw.EMBEDDING_API_KEY,
  );
  if (raw.EMBEDDING_PROVIDER === "anthropic") {
    embeddingEndpoint = {
      ready: false,
      problems: ["Anthropic has no embeddings API: choose openai, gemini, groq or custom"],
    };
  }

  return {
    appUrl: raw.APP_URL,
    databaseUrl: raw.DATABASE_URL,
    llm: llmEndpoint.ready
      ? {
          ready: true,
          config: { ...llmEndpoint.config, fallbackModels: csv(raw.LLM_FALLBACK_MODELS) },
        }
      : llmEndpoint,
    embeddings: embeddingEndpoint.ready
      ? {
          ready: true,
          config: { ...embeddingEndpoint.config, dimensions: raw.EMBEDDING_DIMENSIONS },
        }
      : embeddingEndpoint,
    authSecret: raw.AUTH_SECRET,
    mfaEncryptionKey: raw.MFA_ENCRYPTION_KEY,
    turnstile: {
      siteKey: raw.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
      secret: raw.TURNSTILE_SECRET,
      hostnames: csv(raw.TURNSTILE_HOSTNAMES).map((h) => h.toLowerCase()),
    },
  };
}

/**
 * Reads process.env on every call. Parsing is cheap, and it means a change to
 * .env.local is picked up without restarting anything. It runs when a request
 * needs it, not at import time, so `next build` works in CI without secrets.
 */
export function getEnv(): ServerEnv {
  return parseEnv(process.env);
}

/** Returns a ready feature's config, or throws a clear error naming what's missing. */
export function requireFeature<T>(feature: Feature<T>, name: string): T {
  if (feature.ready) return feature.config;
  throw new EnvError(feature.problems.map((p) => `${name}: ${p}`));
}

/**
 * A summary that is safe to log or show to a developer: feature names and
 * problems only. Never includes a key, password or connection string.
 */
export function summarizeEnv(env: ServerEnv) {
  const turnstileKeys = [env.turnstile.siteKey, env.turnstile.secret].filter(Boolean).length;
  return {
    database: env.databaseUrl ? "ready" : "missing: DATABASE_URL",
    chatModel: env.llm.ready
      ? `ready (${env.llm.config.provider} · ${env.llm.config.model})`
      : `missing: ${env.llm.problems.join("; ")}`,
    embeddings: env.embeddings.ready
      ? `ready (${env.embeddings.config.provider} · ${env.embeddings.config.model} · ${env.embeddings.config.dimensions} dims)`
      : `missing: ${env.embeddings.problems.join("; ")}`,
    ownerLogin: env.authSecret ? "ready" : "missing: AUTH_SECRET",
    twoStepLogin: env.mfaEncryptionKey ? "available" : "off (MFA_ENCRYPTION_KEY not set)",
    botCheck:
      turnstileKeys === 2
        ? "on"
        : turnstileKeys === 0
          ? "off (no Turnstile keys)"
          : "MISCONFIGURED: set both Turnstile keys or neither",
  };
}
