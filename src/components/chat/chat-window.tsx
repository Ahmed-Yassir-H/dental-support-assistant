"use client";
// The customer chat. Runs in the browser and talks to /api/chat.
//
// We don't stream the reply word by word on purpose: the server checks the
// WHOLE answer (are its quotes really in the documents?) before anyone sees
// it, so there's nothing safe to show until that check is done.
import { useEffect, useRef, useState } from "react";
import { ContactForm } from "./contact-form";

type Citation = { position: number; documentName: string; page: number | null; quote: string };
type Message = {
  id: number | string;
  role: "customer" | "assistant";
  content: string;
  outcome?: string | null;
  citations?: Citation[];
  ticket?: { id: string; contactGiven: boolean } | null;
};

const SUGGESTIONS = ["What are your opening hours?", "How much is teeth whitening?", "Do you see children?"];
const MAX_CHARS = 1000;

export function ChatWindow() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Load this visitor's earlier conversation (the server finds it via cookie).
  useEffect(() => {
    fetch("/api/chat")
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((data: { messages: Message[] }) => setMessages((current) => (current.length ? current : data.messages)))
      .catch(() => {});
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    setError(null);
    setSending(true);
    setInput("");
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "customer", content: message }]);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        setInput(message);
        setMessages((m) => m.slice(0, -1));
      } else {
        setMessages((m) => [...m, data.reply]);
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
      setInput(message);
      setMessages((m) => m.slice(0, -1));
    } finally {
      setSending(false);
    }
  }

  async function startOver() {
    await fetch("/api/chat", { method: "DELETE" }).catch(() => {});
    setMessages([]);
    setError(null);
  }

  const markContactGiven = (ticketId: string) =>
    setMessages((m) => m.map((msg) => (msg.ticket?.id === ticketId ? { ...msg, ticket: { id: ticketId, contactGiven: true } } : msg)));

  return (
    <section aria-label="Chat with our assistant" className="flex flex-col overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="font-medium">Ask our assistant</h2>
        {messages.length > 0 && (
          <button type="button" onClick={startOver} className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
            New conversation
          </button>
        )}
      </div>

      <div ref={listRef} role="log" aria-live="polite" className="flex h-[26rem] flex-col gap-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 text-center">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Ask about opening hours, treatments, prices or policies. Answers come only from the clinic&apos;s documents.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-full border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === "customer" ? (
            <div key={m.id} className="max-w-[85%] self-end whitespace-pre-wrap rounded-2xl rounded-br-sm bg-teal-700 px-4 py-2 text-sm text-white">
              {m.content}
            </div>
          ) : (
            <div key={m.id} className="flex max-w-[90%] flex-col gap-2 self-start">
              <div className="whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-zinc-100 px-4 py-2 text-sm dark:bg-zinc-900">
                {m.content}
              </div>
              {!!m.citations?.length && (
                <ul aria-label="Sources" className="flex flex-col gap-1 pl-1">
                  {m.citations.map((c) => (
                    <li key={c.position} className="text-xs text-zinc-600 dark:text-zinc-400">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Source: {c.documentName}
                        {c.page ? `, page ${c.page}` : ""}
                      </span>
                      <q className="mt-0.5 block border-l-2 border-teal-600 pl-2 italic">{c.quote}</q>
                    </li>
                  ))}
                </ul>
              )}
              {m.ticket &&
                (m.ticket.contactGiven ? (
                  <p className="pl-1 text-xs text-teal-700 dark:text-teal-400">Thanks, our team will be in touch.</p>
                ) : (
                  <ContactForm ticketId={m.ticket.id} onSaved={() => markContactGiven(m.ticket!.id)} />
                ))}
            </div>
          ),
        )}

        {sending && (
          <div className="self-start rounded-2xl rounded-bl-sm bg-zinc-100 px-4 py-2 text-sm text-zinc-500 dark:bg-zinc-900" aria-label="Assistant is typing">
            <span className="inline-flex gap-1">
              <span className="animate-pulse">●</span>
              <span className="animate-pulse [animation-delay:150ms]">●</span>
              <span className="animate-pulse [animation-delay:300ms]">●</span>
            </span>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex flex-col gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800"
      >
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex gap-2">
          <label htmlFor="chat-input" className="sr-only">Your question</label>
          <input
            id="chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={MAX_CHARS}
            placeholder="Type your question…"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            Send
          </button>
        </div>
        <p className="text-xs text-zinc-500">
          Not medical advice. In an emergency, call 911. Please don&apos;t share medical details here.
        </p>
      </form>
    </section>
  );
}
