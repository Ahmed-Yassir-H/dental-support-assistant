"use client";
// Two steps on one screen: email + password, then (only if two-step login is
// on) the 6-digit code from the authenticator app or a recovery code.
import { useRouter } from "next/navigation";
import { useState } from "react";

export function LoginForm() {
  const router = useRouter();
  const [step, setStep] = useState<"password" | "code">("password");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const response = await fetch(step === "password" ? "/api/auth/login" : "/api/auth/verify-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        step === "password" ? { email: form.get("email"), password: form.get("password") } : { code: form.get("code") },
      ),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setBusy(false);
    if (!response?.ok) {
      setError(data?.error ?? "Couldn't reach the server. Please try again.");
      // The waiting session expired: start again from the password.
      if (step === "code" && response?.status === 401 && /expired/.test(data?.error ?? "")) setStep("password");
      return;
    }
    if (data.next === "code") {
      setStep("code");
      return;
    }
    router.push("/admin");
    router.refresh();
  }

  const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950";
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {step === "password" ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Email
            <input name="email" type="email" required autoComplete="username" className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Password
            <input name="password" type="password" required autoComplete="current-password" className={field} />
          </label>
        </>
      ) : (
        <label className="flex flex-col gap-1 text-sm">
          Code from your authenticator app
          <input
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={20}
            placeholder="123456"
            className={`${field} tracking-widest`}
          />
          <span className="text-xs text-zinc-500">Lost your phone? Type one of your recovery codes instead.</span>
        </label>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-60">
        {busy ? "Checking…" : step === "password" ? "Sign in" : "Verify"}
      </button>
    </form>
  );
}
