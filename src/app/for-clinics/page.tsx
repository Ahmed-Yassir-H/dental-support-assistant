// The sales page for clinic owners. Static: built once. The results numbers
// come from the latest evaluation run (eval/results/headline.json), and the
// screenshots are the same files the README uses.
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, ToothMark, type IconName } from "@/components/site/icons";
import { contactLink, PRODUCT } from "@/lib/product";
import headline from "../../../eval/results/headline.json";
import conversationShot from "../../../docs/screenshots/dashboard-conversation.png";
import overviewShot from "../../../docs/screenshots/dashboard-overview.png";
import unansweredShot from "../../../docs/screenshots/dashboard-unanswered.png";

export const metadata: Metadata = {
  title: "For dental clinics",
  openGraph: {
    type: "website",
    siteName: "Dental Support Assistant",
    url: "/for-clinics",
    title: "Dental Support Assistant: your clinic's front desk, open 24/7",
    description:
      "An AI assistant for dental clinics in Malaysia. Answers patients 24/7 in Bahasa Malaysia, English and Chinese, books appointments, and passes anything unsure to your staff. Free 30 day pilot for founding clinics.",
  },
  description:
    "An AI front desk for dental clinics in Malaysia. Answers patients 24/7 in Bahasa Malaysia, English and Chinese from your own price list and policies, books appointments, and hands anything it isn't sure about to your staff.",
};

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "clock", title: "Answers 24/7, in seconds", text: "Patients get an answer at 11 pm on a Sunday, not the next working morning." },
  {
    icon: "document",
    title: "Never guesses",
    text: "Every answer is checked against your documents before the patient sees it. If the answer isn't there, it says so and passes the question to your staff.",
  },
  {
    icon: "globe",
    title: "Speaks your patients' languages",
    text: "Bahasa Malaysia, English and Chinese, matching each patient. Your documents can stay in English.",
  },
  { icon: "calendar", title: "Books appointments", text: "Patients pick a free slot themselves. Two people can never book the same time." },
  { icon: "person", title: "No enquiry gets lost", text: "Questions it can't answer reach your team with the patient's phone or email." },
  {
    icon: "chart",
    title: "Shows what patients ask",
    text: "Your dashboard lists the questions your documents don't answer yet, so you know what to add.",
  },
];

const STEPS = [
  { title: "Send us your documents", text: "Your price list, opening hours and clinic policies, as PDF, Word or text files." },
  {
    title: "We set it up for you",
    text: "Your own assistant page with your clinic's name, hours and services. Link it from your website, Google profile, Instagram or WhatsApp status.",
  },
  {
    title: "Patients get answers, your staff get the follow-ups",
    text: "Every conversation, booking and hand-off is waiting in your dashboard.",
  },
];

const FAQ = [
  {
    q: "Will it give medical advice?",
    a: "No. It only answers from your documents, and medical questions are passed to your team. The chat reminds patients to call 999 in an emergency.",
  },
  {
    q: "Do patients see our documents?",
    a: "No. Patients only see a short, friendly answer. The exact line each answer came from is shown to your staff in the dashboard, so you can always check it.",
  },
  {
    q: "What happens when it doesn't know the answer?",
    a: "It says so, asks for the patient's phone number or email, and opens a ticket for your staff. The question also appears in your \"unanswered questions\" list.",
  },
  { q: "Do I need a new website?", a: "No. You get your own assistant page to link from wherever patients find you: your website, Google, Instagram or WhatsApp." },
  {
    q: "Which languages does it speak?",
    a: "It replies in Bahasa Malaysia, English or Chinese, matching the patient. Your documents can stay in one language.",
  },
  { q: "Does it work inside WhatsApp?", a: "Not yet. WhatsApp is next on our list, and founding clinics help decide how it works." },
  {
    q: "What happens to patients' data?",
    a: "Conversations are stored securely and only your staff can see them. The chat asks patients not to share medical details, and your dashboard is protected by a password and optional two-step login.",
  },
  {
    q: "Can I change prices or policies later?",
    a: "Yes. Upload the updated document and the assistant uses it straight away. Changes to booking hours or services are made by us for now.",
  },
];

function Section({ id, eyebrow, title, children }: { id?: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
      <p className="text-sm font-medium text-teal-700 dark:text-teal-400">{eyebrow}</p>
      <h2 className="mt-2 max-w-2xl text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{title}</h2>
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Bubble({ from, children }: { from: "patient" | "assistant"; children: ReactNode }) {
  return from === "patient" ? (
    <div className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-teal-700 px-4 py-2 text-sm text-white">{children}</div>
  ) : (
    <div className="max-w-[90%] self-start rounded-2xl rounded-bl-sm bg-zinc-100 px-4 py-2 text-sm dark:bg-zinc-900">{children}</div>
  );
}

export default function ForClinics() {
  const contact = contactLink();
  const { founding, standard } = PRODUCT.pricing;
  const accuracy = Math.round((headline.correct / headline.questions) * 100);

  const primaryCta = contact ? (
    <a href={contact.href} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-3 font-medium text-white hover:bg-teal-800">
      Book a 15-minute demo <Icon name="arrow" className="h-4 w-4" />
    </a>
  ) : (
    <Link href="/" className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-3 font-medium text-white hover:bg-teal-800">
      Try the live demo <Icon name="arrow" className="h-4 w-4" />
    </Link>
  );
  const secondaryCta = contact ? (
    <Link href="/" className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-5 py-3 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900">
      Try the live demo
    </Link>
  ) : (
    <a href="#pricing" className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-5 py-3 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900">
      See pricing
    </a>
  );

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/90 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/for-clinics" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
              <ToothMark className="h-5 w-5" />
            </span>
            {PRODUCT.name}
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <a href="#how" className="hidden text-zinc-600 hover:text-zinc-900 sm:block dark:text-zinc-400 dark:hover:text-zinc-100">
              How it works
            </a>
            <a href="#pricing" className="hidden text-zinc-600 hover:text-zinc-900 sm:block dark:text-zinc-400 dark:hover:text-zinc-100">
              Pricing
            </a>
            <a href="#faq" className="hidden text-zinc-600 hover:text-zinc-900 sm:block dark:text-zinc-400 dark:hover:text-zinc-100">
              FAQ
            </a>
            <Link href="/" className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800">
              Live demo
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-zinc-200 bg-gradient-to-b from-teal-50 to-transparent dark:border-zinc-800 dark:from-teal-950/40">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:py-24">
            <div className="flex flex-col gap-6">
              <p className="text-sm font-medium text-teal-700 dark:text-teal-400">For dental clinics in Malaysia</p>
              <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Your front desk, open 24/7.</h1>
              <p className="max-w-xl text-lg text-zinc-600 dark:text-zinc-400">
                An AI assistant that answers your patients from your own price list and policies, in Bahasa Malaysia, English
                and Chinese. It books appointments, and passes anything it isn&apos;t sure about to your staff.
              </p>
              <div className="flex flex-wrap gap-3">
                {primaryCta}
                {secondaryCta}
              </div>
              <p className="text-sm text-zinc-500">No new website needed · Set up for you · No contract</p>
            </div>

            <figure aria-label="Example conversation" className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
              <Bubble from="patient">Berapa harga scaling?</Bubble>
              <Bubble from="assistant">Scaling dan polishing berharga RM 150 dan mengambil masa kira-kira 45 minit.</Bubble>
              <Bubble from="patient">Do you open on Sunday?</Bubble>
              <Bubble from="assistant">We&apos;re closed on Sundays and public holidays. On Saturdays we&apos;re open 9:00 am to 5:00 pm.</Bubble>
              <figcaption className="pt-1 text-center text-xs text-zinc-500">Every answer is checked against your documents before the patient sees it.</figcaption>
            </figure>
          </div>
        </section>

        {/* The problem */}
        <Section eyebrow="Sound familiar?" title="Your front desk answers the same questions all day.">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { q: "Berapa harga scaling?", when: "asked again and again, by phone and WhatsApp" },
              { q: "Buka hari Ahad?", when: "at 11 pm, when nobody is there to answer" },
              { q: "Can I come in tomorrow?", when: "while your staff are busy with the patient in front of them" },
            ].map((x) => (
              <div key={x.q} className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
                <p className="text-lg font-medium">“{x.q}”</p>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{x.when}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 max-w-2xl text-zinc-600 dark:text-zinc-400">
            Every unanswered message is a patient who might book somewhere else. {PRODUCT.name} answers them for you, instantly,
            and only with what your clinic has written down.
          </p>
        </Section>

        {/* Features */}
        <div className="border-y border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40">
          <Section eyebrow="What it does" title="Like a receptionist who never sleeps, and never makes things up.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <div key={f.title} className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-400">
                    <Icon name={f.icon} />
                  </span>
                  <h3 className="mt-4 font-medium">{f.title}</h3>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{f.text}</p>
                </div>
              ))}
            </div>
          </Section>
        </div>

        {/* How it works */}
        <Section id="how" eyebrow="How it works" title="Up and running without any work from your staff.">
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex flex-col gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-700 font-semibold text-white">{i + 1}</span>
                <h3 className="mt-2 font-medium">{s.title}</h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">{s.text}</p>
              </li>
            ))}
          </ol>
        </Section>

        {/* Dashboard */}
        <div className="border-y border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40">
          <Section eyebrow="Your dashboard" title="See every conversation, booking and question in one place.">
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <figure className="flex flex-col gap-3">
                <Image src={overviewShot} alt="Dashboard overview: open tickets, upcoming bookings and unanswered questions" className="rounded-xl border border-zinc-200 shadow-sm dark:border-zinc-800" sizes="(min-width: 1024px) 560px, 100vw" />
                <figcaption className="text-sm text-zinc-600 dark:text-zinc-400">What needs attention today, at a glance.</figcaption>
              </figure>
              <div className="flex flex-col gap-6">
                <figure className="flex flex-col gap-3">
                  <Image src={conversationShot} alt="A conversation in the dashboard, each answer with its source" className="rounded-xl border border-zinc-200 shadow-sm dark:border-zinc-800" sizes="(min-width: 1024px) 560px, 100vw" />
                  <figcaption className="text-sm text-zinc-600 dark:text-zinc-400">Your team sees the exact line behind every answer. Patients just get a clean reply.</figcaption>
                </figure>
                <figure className="flex flex-col gap-3">
                  <Image src={unansweredShot} alt="The list of questions patients asked that the documents don't answer" className="rounded-xl border border-zinc-200 shadow-sm dark:border-zinc-800" sizes="(min-width: 1024px) 560px, 100vw" />
                  <figcaption className="text-sm text-zinc-600 dark:text-zinc-400">Questions your documents don&apos;t answer yet, so you know what to add.</figcaption>
                </figure>
              </div>
            </div>
          </Section>
        </div>

        {/* Results */}
        <Section eyebrow="Tested, not just promised" title={`${accuracy}% of ${headline.questions} test questions handled correctly.`}>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { big: `${headline.correct}/${headline.questions}`, small: "real patient questions handled correctly, in English, Bahasa Malaysia and Chinese" },
              { big: String(headline.madeUpAnswers), small: "made-up answers: questions it couldn't answer were passed to staff" },
              { big: `${headline.avgSeconds} s`, small: "average time to answer" },
            ].map((x) => (
              <div key={x.small} className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
                <p className="text-3xl font-semibold text-teal-700 dark:text-teal-400">{x.big}</p>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{x.small}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-zinc-500">
            Our test set includes prices, opening hours, policies, aftercare, questions the documents don&apos;t cover, requests
            for medical advice and attempts to trick it. It runs before every release (last run {headline.date}).
          </p>
        </Section>

        {/* Pricing */}
        <div className="border-y border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40">
          <Section id="pricing" eyebrow="Pricing" title="Less than a sixth of the cost of one extra receptionist.">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="relative flex flex-col rounded-2xl border-2 border-teal-700 bg-white p-6 shadow-sm dark:bg-zinc-950">
                <span className="absolute -top-3 left-6 rounded-full bg-teal-700 px-3 py-0.5 text-xs font-semibold text-white">
                  Only {founding.places} places
                </span>
                <h3 className="font-semibold">Founding clinic</h3>
                <p className="mt-3">
                  <span className="text-4xl font-semibold">RM {founding.monthly}</span>
                  <span className="text-zinc-500"> / month</span>
                </p>
                <p className="text-sm text-zinc-500">after {founding.freeDays} days free</p>
                <ul className="mt-5 flex flex-1 flex-col gap-2 text-sm">
                  {[
                    `Price locked for ${founding.lockedMonths} months`,
                    "Setup included: we load your documents and test it",
                    "Everything in the standard plan",
                    "Help decide what we build next (WhatsApp is first)",
                  ].map((x) => (
                    <li key={x} className="flex gap-2">
                      <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                      {x}
                    </li>
                  ))}
                </ul>
                <div className="mt-6">{primaryCta}</div>
              </div>

              <div className="flex flex-col rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
                <h3 className="font-semibold">Standard</h3>
                <p className="mt-3">
                  <span className="text-4xl font-semibold">RM {standard.monthly}</span>
                  <span className="text-zinc-500"> / month</span>
                </p>
                <p className="text-sm text-zinc-500">+ RM {standard.setup} one-time setup</p>
                <ul className="mt-5 flex flex-1 flex-col gap-2 text-sm">
                  {[
                    "Assistant answering patients 24/7",
                    "Bahasa Malaysia, English and Chinese",
                    "Online booking with no double-bookings",
                    "Hand-offs to your staff, with contact details",
                    "Owner dashboard with two-step login",
                  ].map((x) => (
                    <li key={x} className="flex gap-2">
                      <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="mt-6 text-sm text-zinc-500">No contract. Cancel any time.</p>
          </Section>
        </div>

        {/* FAQ */}
        <Section id="faq" eyebrow="Questions" title="Frequently asked questions">
          <div className="flex max-w-3xl flex-col divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span className="text-zinc-400 transition group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{f.a}</p>
              </details>
            ))}
          </div>
        </Section>

        {/* Final call to action */}
        <section className="bg-teal-800 text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Give your front desk a break.</h2>
              <p className="mt-2 text-teal-100">Try the demo clinic now: ask it anything, in any of the three languages.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/" className="rounded-lg bg-white px-5 py-3 font-medium text-teal-800 hover:bg-teal-50">
                Try the live demo
              </Link>
              {contact && (
                <a href={contact.href} className="rounded-lg border border-teal-300 px-5 py-3 font-medium text-white hover:bg-teal-700">
                  {contact.label}
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-zinc-500 sm:flex-row sm:justify-between sm:px-6">
          <p>{PRODUCT.name} · made in Malaysia</p>
          <p>The demo clinic is fictional.</p>
        </div>
      </footer>
    </>
  );
}
