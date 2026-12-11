// One conversation, as the customer saw it, plus how each reply ended
// (answered / not sure / hand-off...) and the passages it quoted.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Loading, PageHeader } from "@/components/admin/ui";
import { AdminError, getConversation } from "@/lib/admin/queries";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { loadHistory } from "@/lib/chat/service";
import { CLINIC } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { dateTimeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Conversation" };

const OUTCOMES: Record<string, { label: string; colour: "teal" | "amber" | "zinc" | "red" }> = {
  answered: { label: "Answered", colour: "teal" },
  not_confident: { label: "Not sure: ticket", colour: "amber" },
  handoff: { label: "Hand-off: ticket", colour: "amber" },
  booking: { label: "Booking", colour: "teal" },
  smalltalk: { label: "Small talk", colour: "zinc" },
  error: { label: "Error", colour: "red" },
};

/** Quotes grouped by document (and page), so a document is named once, not once per quote. */
function groupSources(citations: { documentName: string; page: number | null; quote: string }[]) {
  const groups = new Map<string, string[]>();
  for (const c of citations) {
    const where = c.page ? `${c.documentName}, page ${c.page}` : c.documentName;
    groups.set(where, [...(groups.get(where) ?? []), c.quote]);
  }
  return [...groups].map(([where, quotes]) => ({ where, quotes }));
}

export default function ConversationPage({ params }: PageProps<"/admin/conversations/[id]">) {
  return (
    <>
      <Link href="/admin/conversations" className="text-sm text-zinc-500 hover:underline">
        ← All conversations
      </Link>
      <Suspense fallback={<Loading what="the conversation" />}>
        <Transcript params={params} />
      </Suspense>
    </>
  );
}

async function Transcript({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const db = getDb();
  let conversation;
  try {
    conversation = await getConversation(db, id);
  } catch (error) {
    if (error instanceof AdminError) notFound();
    throw error;
  }
  const messages = await loadHistory(db, id);

  return (
    <>
      <PageHeader title="Conversation" description={`Started ${dateTimeLabel(conversation.started_at, CLINIC.timeZone)}`} />
      <ol className="flex flex-col gap-3">
        {messages.map((m) => (
          <li key={m.id} className={`flex max-w-[85%] flex-col gap-1 ${m.role === "customer" ? "self-end items-end" : "self-start"}`}>
            <div className={`whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${m.role === "customer" ? "bg-teal-700 text-white" : "bg-zinc-100 dark:bg-zinc-900"}`}>
              {m.content}
            </div>
            {m.outcome && OUTCOMES[m.outcome] && <Badge colour={OUTCOMES[m.outcome].colour}>{OUTCOMES[m.outcome].label}</Badge>}
            {groupSources(m.citations).map((g) => (
              <div key={g.where} className="text-xs text-zinc-600 dark:text-zinc-400">
                <p>
                  Source: <span className="font-medium text-zinc-700 dark:text-zinc-300">{g.where}</span>
                  {g.quotes.length === 1 && (
                    <>
                      {": "}
                      <q className="italic">{g.quotes[0]}</q>
                    </>
                  )}
                </p>
                {g.quotes.length > 1 && (
                  <ul className="mt-0.5 ml-4 list-disc">
                    {g.quotes.map((q) => (
                      <li key={q}>
                        <q className="italic">{q}</q>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {m.ticket && <p className="text-xs text-zinc-500">{m.ticket.contactGiven ? "Contact details left" : "No contact details left"}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}
