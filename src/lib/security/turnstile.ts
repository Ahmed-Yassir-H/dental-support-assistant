// Server-side Cloudflare Turnstile check (stops bots on public forms).
// From the "Cloudflare Turnstile" pattern:
// - OFF when neither key is set (local dev, first deploy): forms just work.
// - Fails CLOSED when only one key is set, when Cloudflare can't be reached,
//   or when Cloudflare's always-pass TEST keys are used in production.
// - The token must be for the right form ("action") and our own domain.
// - Tokens are never logged; only which check failed.
import "server-only";
import { getEnv } from "@/lib/env";

export type TurnstileAction = "chat" | "booking";
export type TurnstileResult = { ok: true } | { ok: false; reason: "missing" | "expired" | "failed" | "unavailable" };

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function turnstileStatus(): "on" | "off" | "misconfigured" {
  const { siteKey, secret } = getEnv().turnstile;
  if (siteKey && secret) return "on";
  return !siteKey && !secret ? "off" : "misconfigured";
}

function allowedHostnames() {
  const env = getEnv();
  const isProduction = process.env.NODE_ENV === "production";
  let hosts = env.turnstile.hostnames;
  if (!hosts.length) {
    try {
      hosts = [new URL(env.appUrl).hostname.toLowerCase()];
    } catch {
      hosts = [];
    }
  }
  return new Set(isProduction ? hosts.filter((h) => !LOCAL.has(h)) : hosts);
}

type SiteverifyResponse = {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
  metadata?: { result_with_testing_key?: boolean };
};

export async function verifyTurnstile(token: unknown, action: TurnstileAction, ip: string): Promise<TurnstileResult> {
  const status = turnstileStatus();
  if (status === "off") return { ok: true };
  if (status === "misconfigured") {
    console.error("[security] Turnstile is half set up: set both NEXT_PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET, or neither.");
    return { ok: false, reason: "unavailable" };
  }
  if (typeof token !== "string" || !token || token.length > 2048) return { ok: false, reason: "missing" };
  const hosts = allowedHostnames();
  if (!hosts.size) return { ok: false, reason: "unavailable" };

  let result: SiteverifyResponse;
  try {
    const response = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret: getEnv().turnstile.secret!,
        response: token,
        ...(ip && ip !== "unknown" ? { remoteip: ip } : {}),
        idempotency_key: crypto.randomUUID(),
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`siteverify HTTP ${response.status}`);
    result = (await response.json()) as SiteverifyResponse;
  } catch (error) {
    console.error("[security] Turnstile unreachable:", (error as Error).message);
    return { ok: false, reason: "unavailable" }; // fail closed
  }

  const codes = result["error-codes"] ?? [];
  const expiredOrFailed = (): TurnstileResult => ({ ok: false, reason: codes.includes("timeout-or-duplicate") ? "expired" : "failed" });

  // Cloudflare's published test keys: fine while developing, never on the live site.
  if (result.metadata?.result_with_testing_key) {
    if (process.env.NODE_ENV === "production") return { ok: false, reason: "unavailable" };
    return result.success === true ? { ok: true } : expiredOrFailed();
  }

  const hostOk = hosts.has(String(result.hostname ?? "").toLowerCase());
  if (result.success === true && result.action === action && hostOk) return { ok: true };

  console.warn(JSON.stringify({ event: "turnstile_rejected", action, codes: codes.join(",") || undefined, hostOk }));
  if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret")) return { ok: false, reason: "unavailable" };
  return expiredOrFailed();
}

/** A message for the customer, and the HTTP status, for a failed check. */
export function turnstileProblem(reason: Exclude<TurnstileResult, { ok: true }>["reason"]) {
  switch (reason) {
    case "missing":
      return { status: 400, message: "Please complete the security check, then try again." };
    case "expired":
      return { status: 400, message: "The security check expired. Please try again." };
    case "failed":
      return { status: 403, message: "The security check didn't pass. Please refresh the page and try again." };
    case "unavailable":
      return { status: 503, message: "The security check isn't available right now. Please try again in a moment." };
  }
}
