import { afterEach, describe, expect, it, vi } from "vitest";
import { turnstileStatus, verifyTurnstile } from "@/lib/security/turnstile";

/** Pretend to be Cloudflare's siteverify endpoint. */
function cloudflareSays(body: object | Error) {
  const fetchMock = vi.fn(async () => {
    if (body instanceof Error) throw body;
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const keys = () => {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
  vi.stubEnv("TURNSTILE_SECRET", "secret-key");
  vi.stubEnv("APP_URL", "https://clinic.example");
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("verifyTurnstile", () => {
  it("is off (and lets everything through) when no keys are set", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    vi.stubEnv("TURNSTILE_SECRET", "");
    expect(turnstileStatus()).toBe("off");
    expect(await verifyTurnstile(undefined, "chat", "1.2.3.4")).toEqual({ ok: true });
  });

  it("refuses everything when only one key is set (half set up)", async () => {
    vi.stubEnv("TURNSTILE_SECRET", "secret-key");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect(await verifyTurnstile("token", "chat", "1.2.3.4")).toEqual({ ok: false, reason: "unavailable" });
  });

  it("accepts a valid token for the right form and domain, without sending the secret anywhere else", async () => {
    keys();
    const fetchMock = cloudflareSays({ success: true, action: "booking", hostname: "clinic.example" });
    expect(await verifyTurnstile("token", "booking", "1.2.3.4")).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(String(init.body)).toContain("remoteip=1.2.3.4");
  });

  it("rejects a token made for another form or another site", async () => {
    keys();
    cloudflareSays({ success: true, action: "chat", hostname: "clinic.example" });
    expect(await verifyTurnstile("token", "booking", "1.2.3.4")).toEqual({ ok: false, reason: "failed" });
    cloudflareSays({ success: true, action: "booking", hostname: "evil.example" });
    expect(await verifyTurnstile("token", "booking", "1.2.3.4")).toEqual({ ok: false, reason: "failed" });
  });

  it("asks for a fresh token when one was reused, and needs a token at all", async () => {
    keys();
    cloudflareSays({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyTurnstile("token", "chat", "1.2.3.4")).toEqual({ ok: false, reason: "expired" });
    expect(await verifyTurnstile("", "chat", "1.2.3.4")).toEqual({ ok: false, reason: "missing" });
  });

  it("fails closed when Cloudflare can't be reached", async () => {
    keys();
    cloudflareSays(new Error("network down"));
    expect(await verifyTurnstile("token", "chat", "1.2.3.4")).toEqual({ ok: false, reason: "unavailable" });
  });

  it("allows Cloudflare's test keys while developing but never in production", async () => {
    keys();
    cloudflareSays({ success: true, metadata: { result_with_testing_key: true } });
    expect(await verifyTurnstile("token", "chat", "1.2.3.4")).toEqual({ ok: true });
    // Cloudflare's "token already spent" test key (found in a live check).
    cloudflareSays({ success: false, "error-codes": ["timeout-or-duplicate"], metadata: { result_with_testing_key: true } });
    expect(await verifyTurnstile("token", "chat", "1.2.3.4")).toEqual({ ok: false, reason: "expired" });
    cloudflareSays({ success: true, metadata: { result_with_testing_key: true } });
    vi.stubEnv("NODE_ENV", "production");
    expect(await verifyTurnstile("token", "chat", "1.2.3.4")).toEqual({ ok: false, reason: "unavailable" });
  });
});
