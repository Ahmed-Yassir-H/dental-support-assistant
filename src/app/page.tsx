// Home page: the clinic's support assistant. The page itself is static (built
// once); the chat window loads the visitor's conversation in the browser.
import { ChatWindow } from "@/components/chat/chat-window";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-medium uppercase tracking-wide text-teal-700 dark:text-teal-400">
          Demo Dental Clinic
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Questions about your visit? Ask our assistant.
        </h1>
        <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
          A portfolio demo of an AI support assistant that only answers from the clinic&apos;s
          documents, shows its sources, and hands you to a person when it isn&apos;t sure.
        </p>
      </header>

      <ChatWindow />

      <p className="text-sm text-zinc-500">Booking an appointment in the chat is coming soon.</p>
    </main>
  );
}
