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
            {m.citations.map((c) => (
              <p key={c.position} className="text-xs text-zinc-600 dark:text-zinc-400">
                Source: {c.documentName}
                {c.page ? `, page ${c.page}` : ""}: <q className="italic">{c.quote}</q>
              </p>
            ))}
            {m.ticket && <p className="text-xs text-zinc-500">{m.ticket.contactGiven ? "Contact details left" : "No contact details left"}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}
