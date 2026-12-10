"use client";
// A button that POSTs to an owner API, then reloads the page's data.
// Used for "Resolve" on tickets and "Cancel" on bookings.
import { useRouter } from "next/navigation";
import { useState } from "react";

export function ActionButton({
  url,
  label,
  confirm,
  askNote,
  tone = "teal",
}: {
  url: string;
  label: string;
  /** A question to confirm first (for things that can't be undone). */
  confirm?: string;
  /** Ask for an optional note to save with the action. */
  askNote?: string;
  tone?: "teal" | "red";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (confirm && !window.confirm(confirm)) return;
    const note = askNote ? window.prompt(askNote) : undefined;
    if (note === null) return; // pressed Cancel on the note box
    setBusy(true);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(note ? { note } : {}),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => ({}));
      window.alert(data?.error ?? "That didn't work. Please try again.");
      return;
    }
    router.refresh();
  }

  const colours =
    tone === "red"
      ? "text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
      : "text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950";
  return (
    <button type="button" onClick={run} disabled={busy} className={`whitespace-nowrap rounded-md px-2 py-1 text-sm font-medium disabled:opacity-60 ${colours}`}>
      {busy ? "Working…" : label}
    </button>
  );
}
