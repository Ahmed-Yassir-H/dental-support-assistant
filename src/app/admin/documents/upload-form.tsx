"use client";
// The upload box. Runs in the browser: it sends the file to POST
// /api/documents and shows the result. The size check here is only for a
// faster message; the server checks everything again.
import { useRouter } from "next/navigation";
import { useState } from "react";

type Status = { kind: "idle" | "busy" | "done" | "error"; message?: string };

export function UploadForm() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = (form.elements.namedItem("file") as HTMLInputElement).files?.[0];
    if (!file) return setStatus({ kind: "error", message: "Choose a file first." });
    if (file.size > 4 * 1024 * 1024) {
      return setStatus({ kind: "error", message: "The file is larger than 4 MB." });
    }

    setStatus({ kind: "busy", message: `Reading "${file.name}"…` });
    const body = new FormData();
    body.append("file", file);
    try {
      const response = await fetch("/api/documents", { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return setStatus({ kind: "error", message: data.error ?? `Upload failed (HTTP ${response.status}).` });
      }
      const pages = data.pageCount ? ` from ${data.pageCount} pages` : "";
      setStatus({ kind: "done", message: `Added "${data.filename}": ${data.chunkCount} passages${pages}.` });
      form.reset();
      router.refresh(); // reload the document list from the server
    } catch {
      setStatus({ kind: "error", message: "Couldn't reach the server." });
    }
  }

  const colour =
    status.kind === "error"
      ? "text-red-700 dark:text-red-400"
      : status.kind === "done"
        ? "text-teal-700 dark:text-teal-400"
        : "text-zinc-600 dark:text-zinc-400";

  return (
    <form onSubmit={upload} className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
      <label htmlFor="file" className="font-medium">
        Upload a document
      </label>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        PDF, DOCX or TXT, up to 4 MB. The assistant answers only from these documents.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          id="file"
          name="file"
          type="file"
          accept=".pdf,.docx,.txt"
          className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium dark:file:bg-zinc-800"
        />
        <button
          type="submit"
          disabled={status.kind === "busy"}
          className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {status.kind === "busy" ? "Uploading…" : "Upload"}
        </button>
      </div>
      <p role="status" aria-live="polite" className={`min-h-5 text-sm ${colour}`}>
        {status.message}
      </p>
    </form>
  );
}
