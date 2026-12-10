"use client";
// Turning two-step login on: scan the QR code (drawn on our server), prove
// the app works with one code, then save the recovery codes, which are shown
// once only. Turning it off needs a current code.
import { useRouter } from "next/navigation";
import { useState } from "react";

type Setup = { qrDataUrl: string; manualKey: string };

async function post(path: string, body: object = {}) {
  const response = await fetch(`/api/auth/two-step/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = response?.status === 204 ? {} : await response?.json().catch(() => ({}));
  if (!response?.ok) throw new Error(data?.error ?? "Couldn't reach the server.");
  return data;
}

export function TwoStepSettings({ email, enabled, available }: { email: string; enabled: boolean; available: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = "w-40 rounded-lg border border-zinc-300 bg-white px-3 py-2 tracking-widest dark:border-zinc-700 dark:bg-zinc-950";
  const button = "rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60";
  const codeFrom = (e: React.FormEvent<HTMLFormElement>) => String(new FormData(e.currentTarget).get("code") ?? "");

  if (recoveryCodes) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-teal-600 p-5">
        <h2 className="font-medium">Two-step login is on. Save your recovery codes now.</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          If you lose your phone, each code lets you sign in once. They won&apos;t be shown again. Store them in a password manager.
        </p>
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5">
          {recoveryCodes.map((c) => (
            <li key={c} className="rounded bg-zinc-100 px-2 py-1 text-center dark:bg-zinc-900">
              {c}
            </li>
          ))}
        </ul>
        <div className="flex gap-3">
          <button type="button" className={button} onClick={() => navigator.clipboard?.writeText(recoveryCodes.join("\n"))}>
            Copy codes
          </button>
          <button type="button" className="text-sm text-zinc-600 hover:underline dark:text-zinc-400" onClick={() => { setRecoveryCodes(null); router.refresh(); }}>
            I&apos;ve saved them
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
      <p className="text-sm">
        Signed in as <span className="font-medium">{email}</span>. Two-step login is{" "}
        <span className={enabled ? "font-medium text-teal-700 dark:text-teal-400" : "font-medium text-amber-700 dark:text-amber-400"}>{enabled ? "on" : "off"}</span>.
      </p>

      {!available && !enabled && (
        <p className="text-sm text-amber-800 dark:text-amber-300">Two-step login needs MFA_ENCRYPTION_KEY set on the server.</p>
      )}

      {!enabled && available && !setup && (
        <button type="button" disabled={busy} className={`${button} self-start`} onClick={() => run(async () => setSetup(await post("setup")))}>
          Turn on two-step login
        </button>
      )}

      {!enabled && setup && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const code = codeFrom(e);
            void run(async () => setRecoveryCodes((await post("enable", { code })).recoveryCodes));
          }}
        >
          <p className="text-sm">1. Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made on our server, nothing to optimise */}
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={220} height={220} className="rounded-lg bg-white p-2" />
          <p className="text-xs text-zinc-500">
            Can&apos;t scan? Enter this key: <code className="break-all font-mono">{setup.manualKey}</code>
          </p>
          <label className="flex flex-col gap-1 text-sm">
            2. Type the 6-digit code it shows
            <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" className={field} />
          </label>
          <button type="submit" disabled={busy} className={`${button} self-start`}>
            Turn on
          </button>
        </form>
      )}

      {enabled && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const code = codeFrom(e);
            if (!window.confirm("Turn off two-step login? Your password alone will then open the dashboard.")) return;
            void run(async () => {
              await post("disable", { code });
              router.refresh();
            });
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            To turn it off, type a current code (or a recovery code)
            <input name="code" required autoComplete="one-time-code" maxLength={20} className={field} />
          </label>
          <button type="submit" disabled={busy} className="self-start rounded-lg border border-red-700 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-950">
            Turn off two-step login
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <p className="text-xs text-zinc-500">Turning two-step login on or off signs you out on every other device.</p>
    </section>
  );
}
