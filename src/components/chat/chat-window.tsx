"use client";
// The customer chat. Runs in the browser and talks to /api/chat.
//
// We don't stream the reply word by word on purpose: the server checks the
// WHOLE answer (are its quotes really in the documents?) before anyone sees
// it, so there's nothing safe to show until that check is done.
import { useEffect, useRef, useState } from "react";
import { Turnstile, TURNSTILE_SITE_KEY } from "../turnstile";
import { BookingForm, type BookingPrefill } from "./booking-form";
import { ContactForm } from "./contact-form";

type Citation = { position: number; documentName: string; page: number | null; quote: string };
type Message = {
  id: number | string;
  role: "customer" | "assistant";
  content: string;
  outcome?: string | null;
  citations?: Citation[];
  ticket?: { id: string; contactGiven: boolean } | null;
  booking?: BookingPrefill;
};

const SUGGESTIONS = ["What are your opening hours?", "Berapa harga scaling?", "Do you accept DuitNow QR?", "孩子几岁可以看牙？"];
const MAX_CHARS = 1000;

export function ChatWindow() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Where the booking form is open: under a reply (its id), at the end ("new"), or closed. */
  const [bookingAt, setBookingAt] = useState<number | string | null>(null);
  const [bookingPrefill, setBookingPrefill] = useState<BookingPrefill | undefined>();
  /** The bot check is needed once, when a new conversation starts. */
  const [hasConversation, setHasConversation] = useState(false);
  const [chatToken, setChatToken] = useState<string | null>(null);
  const [chatAttempt, setChatAttempt] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Load this visitor's earlier conversation (the server finds it via cookie).
  useEffect(() => {
    fetch("/api/chat")
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((data: { messages: Message[] }) => {
        setMessages((current) => (current.length ? current : data.messages));
        if (data.messages.length) setHasConversation(true);
      })
      .catch(() => {});
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending, bookingAt]);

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
        body: JSON.stringify({ message, ...(hasConversation ? {} : { turnstileToken: chatToken }) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!hasConversation) setChatAttempt((n) => n + 1); // tokens work once
      if (!response.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        setInput(message);
        setMessages((m) => m.slice(0, -1));
      } else {
        const reply: Message = data.reply;
        setHasConversation(true);
        setMessages((m) => [...m, reply]);
        if (reply.outcome === "booking" && reply.booking) {
          setBookingPrefill(reply.booking);
          setBookingAt(reply.id);
        }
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
    setBookingAt(null);
    setHasConversation(false);
  }

  function openBooking() {
    setBookingPrefill(undefined);
    setBookingAt("new");
  }

  function booked(confirmation: string) {
    setMessages((m) => [...m, { id: `booked-${Date.now()}`, role: "assistant", content: confirmation, outcome: "booking" }]);
    setBookingAt(null);
  }

  const bookingForm = (
    <BookingForm key={String(bookingAt)} prefill={bookingPrefill} onBooked={booked} onClose={() => setBookingAt(null)} />
  );

  const markContactGiven = (ticketId: string) =>
    setMessages((m) => m.map((msg) => (msg.ticket?.id === ticketId ? { ...msg, ticket: { id: ticketId, contactGiven: true } } : msg)));

  return (
    <section aria-label="Chat with our assistant" className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-700 text-sm font-semibold text-white" aria-hidden="true">
            AI
            <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 dark:border-zinc-950" />
          </span>
          <div className="min-w-0 leading-tight">
            <h2 className="truncate font-medium">Ask our assistant</h2>
            <p className="truncate text-xs text-zinc-500">Replies in seconds, day or night</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={startOver}
              aria-label="Start a new conversation"
              className="whitespace-nowrap text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              New chat
            </button>
          )}
          <button
            type="button"
            onClick={openBooking}
            className="whitespace-nowrap rounded-lg border border-teal-700 px-3 py-1 text-sm font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950"
          >
            Book a visit
          </button>
        </div>
      </div>

      <div ref={listRef} role="log" aria-live="polite" className="flex h-[28rem] flex-col gap-4 overflow-y-auto px-4 py-4 lg:h-[32rem]">
        {messages.length === 0 && bookingAt === null && (
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 text-center">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Ask about opening hours, treatments, prices or policies, in English, Bahasa Malaysia or <span className="whitespace-nowrap">中文</span>. Answers come only
              from the clinic&apos;s documents.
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
              {bookingAt === m.id && bookingForm}
            </div>
          ),
        )}

        {bookingAt === "new" && bookingForm}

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
        {!hasConversation && TURNSTILE_SITE_KEY && <Turnstile action="chat" onToken={setChatToken} resetKey={chatAttempt} />}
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
          Not medical advice. In an emergency, call 999. Please don&apos;t share medical details here.
        </p>
      </form>
    </section>
  );
}
