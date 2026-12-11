// Home page: what a patient sees on the (fictional) clinic's website, with the
// assistant as the centrepiece. The page itself is static (built once); the
// chat window loads the visitor's conversation in the browser.
import Link from "next/link";
import type { ReactNode } from "react";
import { ChatWindow } from "@/components/chat/chat-window";
import { Icon, ToothMark, type IconName } from "@/components/site/icons";
import { CLINIC, openingHours } from "@/lib/clinic";
import { PRODUCT } from "@/lib/product";

function InfoCard({ icon, title, wide, children }: { icon: IconName; title: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 ${wide ? "sm:col-span-2" : ""}`}>
      <p className="mb-2 flex items-center gap-2 text-sm font-medium">
        <Icon name={icon} className="h-4 w-4 text-teal-700 dark:text-teal-400" />
        {title}
      </p>
      <div className="text-sm text-zinc-600 dark:text-zinc-400">{children}</div>
    </div>
  );
}

const PROMISES = [
  "Answers come only from the clinic's own documents, with the source shown",
  "Not sure? It passes your question to our team instead of guessing",
  "Book a visit any time, day or night",
];

export default function Home() {
  return (
    <>
      <div className="bg-teal-800 px-4 py-2 text-center text-sm text-teal-50">
        <span className="font-semibold">Live demo</span> of {PRODUCT.name}. This clinic is fictional.{" "}
        <Link href="/for-clinics" className="whitespace-nowrap font-semibold underline underline-offset-2 hover:text-white">
          Run a dental clinic? See what it can do for you →
        </Link>
      </div>

      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white">
              <ToothMark className="h-6 w-6" />
            </span>
            <div className="leading-tight">
              <p className="font-semibold">{CLINIC.name}</p>
              <p className="text-sm text-zinc-500">{CLINIC.city}</p>
            </div>
          </div>
          <p className="hidden items-center gap-2 text-sm text-zinc-600 sm:flex dark:text-zinc-400">
            <Icon name="phone" className="h-4 w-4" />
            Call or WhatsApp <span className="font-medium text-zinc-900 dark:text-zinc-100">{CLINIC.phone}</span>
          </p>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-x-12 lg:py-14">
        <section aria-label="About the clinic" className="flex flex-col gap-5 lg:col-start-1">
          <p className="text-sm font-medium text-teal-700 dark:text-teal-400">Family dentistry in {CLINIC.city}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Questions about your visit? Ask us any time.</h1>
          <p className="text-zinc-600 dark:text-zinc-400">
            Our assistant answers from the clinic&apos;s own price list and policies, in Bahasa Malaysia, English or <span className="whitespace-nowrap">中文</span>, and
            books your visit in a few taps.
          </p>
          <ul className="flex flex-col gap-2 text-sm">
            {PROMISES.map((p) => (
              <li key={p} className="flex gap-2">
                <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                {p}
              </li>
            ))}
          </ul>
        </section>

        <div id="chat" className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <ChatWindow />
        </div>

        <section aria-label="Clinic information" className="grid gap-3 self-start sm:grid-cols-2 lg:col-start-1">
          <InfoCard icon="clock" title="Opening hours" wide>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
              {openingHours().map((r) => (
                <div key={r.days} className="contents">
                  <dt className="whitespace-nowrap">{r.days}</dt>
                  <dd className="whitespace-nowrap text-zinc-900 dark:text-zinc-100">{r.hours}</dd>
                </div>
              ))}
              <dt className="whitespace-nowrap">Public holidays</dt>
              <dd className="text-zinc-900 dark:text-zinc-100">Closed</dd>
            </dl>
          </InfoCard>
          <InfoCard icon="pin" title="Address">
            {CLINIC.address}
          </InfoCard>
          <InfoCard icon="phone" title="Phone & WhatsApp">
            {CLINIC.phone}
            <br />
            {CLINIC.email}
          </InfoCard>
          <InfoCard icon="globe" title="We speak" wide>
            {CLINIC.languages.join(", ")}
          </InfoCard>
        </section>
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-zinc-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            {CLINIC.name} is fictional: its prices, people and address are made up for this demo.
          </p>
          <Link href="/for-clinics" className="font-medium text-teal-700 hover:underline dark:text-teal-400">
            {PRODUCT.name} for clinics →
          </Link>
        </div>
      </footer>
    </>
  );
}
