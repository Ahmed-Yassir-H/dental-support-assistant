"use client";
// Shown under a reply that opened a ticket: the customer can leave an email
// or phone number so staff can follow up.
import { useState } from "react";

export function ContactForm({ ticketId, onSaved }: { ticketId: string; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const response = await fetch("/api/chat/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ticketId,
        name: form.get("name"),
        email: form.get("email"),
        phone: form.get("phone"),
      }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) return onSaved();
    const data = await response?.json().catch(() => ({}));
    setError(data?.error ?? "Couldn't save your details. Please try again.");
  }

  const field =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
  return (
    <form onSubmit={submit} className="mt-2 flex flex-col gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <p className="text-sm font-medium">How can our team reach you?</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <input name="name" autoComplete="name" placeholder="Name (optional)" aria-label="Name" maxLength={100} className={field} />
        <input name="email" type="email" autoComplete="email" placeholder="Email" aria-label="Email" className={field} />
        <input name="phone" type="tel" autoComplete="tel" placeholder="or phone" aria-label="Phone" className={field} />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy ? "Sending…" : "Send"}
        </button>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      </div>
    </form>
  );
}
