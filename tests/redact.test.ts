import { describe, expect, it } from "vitest";
import { redactSecrets } from "@/lib/redact";

// Fake keys are built at runtime so this file doesn't contain anything that
// looks like a real key (the pre-commit hook would rightly block it).
const fakeGroqKey = "gsk_" + "A1b2C3d4".repeat(4);
const fakeOpenAiKey = "sk-" + "proj".repeat(6);

describe("redactSecrets", () => {
  it("removes known secret values", () => {
    expect(redactSecrets("bad key my-own-secret-value!", ["my-own-secret-value"])).toBe(
      "bad key [redacted]!",
    );
  });

  it("removes key-shaped text, including partly masked keys from provider errors", () => {
    const out = redactSecrets(`groq ${fakeGroqKey}; openai said: Incorrect API key provided: sk-abc1***wxyz`);
    expect(out).not.toContain(fakeGroqKey);
    expect(out).not.toContain("sk-abc1");
    expect(redactSecrets(fakeOpenAiKey)).toBe("[redacted]");
  });

  it("hides only the password inside a database URL", () => {
    expect(redactSecrets("postgresql://app:" + "pa55word@db.example/x")).toBe(
      "postgresql://app:" + "[redacted]@db.example/x",
    );
  });
});
