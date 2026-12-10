"use client";
// The booking form shown inside the chat. The model may pre-fill a service
// and a day from what the customer wrote, but the customer always picks a
// real free time and confirms; the server checks everything again.
import { useCallback, useEffect, useState } from "react";
import { CLINIC } from "@/lib/clinic";
import { Turnstile } from "../turnstile";

type Slot = { startsAt: string; endsAt: string; label: string };
type Day = { date: string; label: string; slots: Slot[] };
export type BookingPrefill = { serviceId: string | null; date: string | null };

async function fetchDays(service: string): Promise<Day[] | null> {
  const response = await fetch(`/api/bookings/availability?service=${encodeURIComponent(service)}`).catch(() => null);
  if (!response?.ok) return null;
  return ((await response.json()) as { days: Day[] }).days;
}

export function BookingForm({
  prefill,
  onBooked,
  onClose,
}: {
  prefill?: BookingPrefill;
  onBooked: (confirmation: string) => void;
  onClose: () => void;
}) {
  const [serviceId, setServiceId] = useState(prefill?.serviceId ?? CLINIC.services[0].id);
  const [days, setDays] = useState<Day[] | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  /** Shows fetched days, choosing the wanted day if it has free times. */
  const showDays = useCallback((fetched: Day[] | null, wantedDate: string | null) => {
    if (!fetched) {
      setDays([]);
      setError("Couldn't load free times. Please try again.");
      return;
    }
    setDays(fetched);
    const match = wantedDate && fetched.find((d) => d.date === wantedDate);
    setDate(match ? match.date : (fetched[0]?.date ?? null));
    setNote(wantedDate && !match ? "That day has no free times, so here are the nearest days." : null);
  }, []);

  /** Reloads free times, e.g. after changing treatment or when a time was just taken. */
  function loadDays(service: string, wantedDate: string | null) {
    setDays(null);
    setStartsAt(null);
    void fetchDays(service).then((fetched) => showDays(fetched, wantedDate));
  }

  // First open: fetch times for the pre-filled (or first) treatment.
  useEffect(() => {
    let cancelled = false;
    void fetchDays(serviceId).then((fetched) => !cancelled && showDays(fetched, prefill?.date ?? null));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!startsAt) return setError("Pick a time first.");
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const response = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceId,
        startsAt,
        name: form.get("name"),
        email: form.get("email"),
        phone: form.get("phone"),
        turnstileToken: token,
      }),
    }).catch(() => null);
    setBusy(false);
    setAttempt((n) => n + 1); // a Turnstile token works once: fetch a new one
    const data = await response?.json().catch(() => ({}));
    if (response?.status === 201) return onBooked(data.booking.confirmation);
    setError(data?.error ?? "Couldn't book that. Please try again.");
    if (response?.status === 409) void loadDays(serviceId, date); // the time was taken: refresh
  }

  const selectedDay = days?.find((d) => d.date === date);
  const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";
  const chip = (active: boolean) =>
    `shrink-0 rounded-lg border px-3 py-1.5 text-sm ${
      active
        ? "border-teal-700 bg-teal-700 text-white"
        : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
    }`;

  return (
    <form onSubmit={submit} aria-label="Book an appointment" className="flex w-full flex-col gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <p className="font-medium">Book an appointment</p>
        <button type="button" onClick={onClose} className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
          Close
        </button>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Treatment
        <select
          value={serviceId}
          onChange={(e) => {
            setServiceId(e.target.value);
            void loadDays(e.target.value, date);
          }}
          className={field}
        >
          {CLINIC.services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.minutes} min)
            </option>
          ))}
        </select>
      </label>

      {days === null ? (
        <p className="text-sm text-zinc-500">Loading free times…</p>
      ) : days.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">No free times in the next two weeks. Ask me to pass a message to the team.</p>
      ) : (
        <>
          {note && <p className="text-sm text-amber-700 dark:text-amber-400">{note}</p>}
          <div role="group" aria-label="Day" className="flex gap-2 overflow-x-auto pb-1">
            {days.map((d) => (
              <button key={d.date} type="button" aria-pressed={d.date === date} onClick={() => { setDate(d.date); setStartsAt(null); }} className={chip(d.date === date)}>
                {d.label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Time" className="flex flex-wrap gap-2">
            {selectedDay?.slots.map((s) => (
              <button key={s.startsAt} type="button" aria-pressed={s.startsAt === startsAt} onClick={() => setStartsAt(s.startsAt)} className={chip(s.startsAt === startsAt)}>
                {s.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-zinc-500">Times are in the clinic&apos;s local time.</p>
        </>
      )}

      <div className="grid gap-2 sm:grid-cols-3">
        <input name="name" required maxLength={100} autoComplete="name" placeholder="Your name" aria-label="Your name" className={field} />
        <input name="email" type="email" autoComplete="email" placeholder="Email" aria-label="Email" className={field} />
        <input name="phone" type="tel" autoComplete="tel" placeholder="or phone" aria-label="Phone" className={field} />
      </div>

      <Turnstile action="booking" onToken={setToken} resetKey={attempt} />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy || !startsAt}
          className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy ? "Booking…" : "Confirm booking"}
        </button>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      </div>
    </form>
  );
}
