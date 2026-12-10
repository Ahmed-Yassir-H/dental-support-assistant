"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function DeleteButton({ id, filename }: { id: string; filename: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!window.confirm(`Delete "${filename}"? The assistant will stop using it.`)) return;
    setBusy(true);
    const response = await fetch(`/api/documents/${id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => ({}));
      window.alert(data?.error ?? "Delete failed.");
      return;
    }
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={remove}
      disabled={busy}
      aria-label={`Delete ${filename}`}
      className="rounded-md px-2 py-1 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-950"
    >
      {busy ? "Deleting…" : "Delete"}
    </button>
  );
}
