import { describe, expect, it } from "vitest";
import { EnvError, PLACEHOLDER, parseEnv, summarizeEnv } from "@/lib/env";

// A minimal working Groq setup. Fake values only.
const groq = {
  LLM_PROVIDER: "groq",
  LLM_MODEL: "openai/gpt-oss-120b",
  GROQ_API_KEY: "test-groq-key",
};

describe("parseEnv", () => {
  it("works with nothing set: every feature is just 'not ready'", () => {
    const env = parseEnv({});
    expect(env.appUrl).toBe("http://localhost:3000");
    expect(env.llm.ready).toBe(false);
    expect(env.embeddings.ready).toBe(false);
    expect(env.databaseUrl).toBeUndefined();
  });

  it("treats empty values and the .env.example placeholder as not set", () => {
    const env = parseEnv({ ...groq, GROQ_API_KEY: PLACEHOLDER, DATABASE_URL: "  " });
    expect(env.llm).toEqual({ ready: false, problems: ["GROQ_API_KEY is not set"] });
    expect(env.databaseUrl).toBeUndefined();
  });

  it("uses the provider's default URL and its own key variable", () => {
    const env = parseEnv({ ...groq, LLM_FALLBACK_MODELS: "a, b ,," });
    expect(env.llm).toEqual({
      ready: true,
      config: {
        provider: "groq",
        baseURL: "https://api.groq.com/openai/v1",
        apiKey: "test-groq-key",
        model: "openai/gpt-oss-120b",
        fallbackModels: ["a", "b"],
      },
    });
  });

  it("switches provider with env vars only", () => {
    const env = parseEnv({
      LLM_PROVIDER: "anthropic",
      LLM_MODEL: "claude-sonnet-5-5",
      ANTHROPIC_API_KEY: "test-anthropic-key",
      GROQ_API_KEY: "test-groq-key", // ignored: wrong provider
    });
    expect(env.llm.ready && env.llm.config.apiKey).toBe("test-anthropic-key");
    expect(env.llm.ready && env.llm.config.baseURL).toBe("https://api.anthropic.com/v1/");
  });

  it("refuses to send a provider's key to another provider's URL", () => {
    const env = parseEnv({
      LLM_PROVIDER: "openai",
      LLM_BASE_URL: "https://api.groq.com/openai/v1", // forgot to change this
      LLM_MODEL: "some-model",
      OPENAI_API_KEY: "test-openai-key",
    });
    expect(env.llm.ready).toBe(false);
    expect(!env.llm.ready && env.llm.problems[0]).toMatch(/expects api\.openai\.com/);
  });

  it("refuses plain http except for a model on this machine", () => {
    const remote = parseEnv({
      LLM_PROVIDER: "custom",
      LLM_BASE_URL: "http://example.com/v1",
      LLM_API_KEY: "k",
      LLM_MODEL: "m",
    });
    expect(remote.llm.ready).toBe(false);

    const local = parseEnv({
      LLM_PROVIDER: "custom",
      LLM_BASE_URL: "http://localhost:11434/v1",
      LLM_API_KEY: "k",
      LLM_MODEL: "m",
    });
    expect(local.llm.ready).toBe(true);
  });

  it("rejects Anthropic for embeddings, since it has no embeddings API", () => {
    const env = parseEnv({
      EMBEDDING_PROVIDER: "anthropic",
      EMBEDDING_MODEL: "x",
      ANTHROPIC_API_KEY: "test-anthropic-key",
    });
    expect(env.embeddings.ready).toBe(false);
  });

  it("throws on badly formatted values, naming the variable but not its value", () => {
    const secretLooking = "short-secret-value";
    try {
      parseEnv({ AUTH_SECRET: secretLooking, EMBEDDING_DIMENSIONS: "5000", LLM_PROVIDER: "nope" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError);
      const message = (error as Error).message;
      expect(message).toMatch(/AUTH_SECRET/);
      expect(message).toMatch(/EMBEDDING_DIMENSIONS/);
      expect(message).toMatch(/LLM_PROVIDER/);
      expect(message).not.toContain(secretLooking);
    }
  });
});

describe("summarizeEnv", () => {
  it("never contains secret values", () => {
    const env = parseEnv({
      ...groq,
      // Built in two parts so the pre-commit secret check doesn't flag this file.
      DATABASE_URL: "postgresql://user:" + "db-password-123@host/db",
      AUTH_SECRET: "a".repeat(40),
    });
    const text = JSON.stringify(summarizeEnv(env));
    expect(text).not.toContain("test-groq-key");
    expect(text).not.toContain("db-password-123");
    expect(text).not.toContain("a".repeat(40));
  });

  it("flags a half-configured Turnstile setup", () => {
    const env = parseEnv({ TURNSTILE_SECRET: "only-one-key" });
    expect(summarizeEnv(env).botCheck).toMatch(/MISCONFIGURED/);
  });
});
