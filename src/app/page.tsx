// Placeholder home page. The chat widget replaces the "coming soon" cards in
// milestone 4, and the owner link goes live in milestone 6.
const upcoming = [
  {
    title: "Ask our assistant",
    body: "Opening hours, treatments, prices and insurance, answered from the clinic's own documents with the source shown.",
  },
  {
    title: "Book an appointment",
    body: "Pick a free slot right in the chat. If the assistant isn't sure about something, a staff member follows up.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 py-16 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-medium uppercase tracking-wide text-teal-700 dark:text-teal-400">
          Demo Dental Clinic
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Questions about your visit? Ask our assistant.
        </h1>
        <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
          A portfolio demo of an AI support assistant that only answers from the clinic&apos;s
          documents, and hands you to a person when it isn&apos;t sure.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2" aria-label="Coming soon">
        {upcoming.map((item) => (
          <div
            key={item.title}
            className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800"
          >
            <h2 className="font-medium">{item.title}</h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{item.body}</p>
            <p className="mt-4 text-xs font-medium text-zinc-500">Coming soon</p>
          </div>
        ))}
      </section>
    </main>
  );
}
