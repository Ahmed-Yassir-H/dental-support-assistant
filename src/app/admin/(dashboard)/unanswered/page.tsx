// Questions the assistant couldn't answer from the documents, grouped, most
// asked first: a to-do list for what the documents should cover.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Empty, Loading, PageHeader, Table } from "@/components/admin/ui";
import { listUnanswered } from "@/lib/admin/queries";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { CLINIC } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { dateTimeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Unanswered questions" };

export default function UnansweredPage() {
  return (
    <>
      <PageHeader
        title="Unanswered questions"
        description="What customers asked that your documents don't answer. Add the answers to a document, upload it, then resolve the tickets."
      />
      <Suspense fallback={<Loading what="questions" />}>
        <Unanswered />
      </Suspense>
    </>
  );
}

async function Unanswered() {
  await requireOwnerPage();
  const rows = await listUnanswered(getDb());
  if (!rows.length) return <Empty>Nothing yet: every question so far was answered from your documents.</Empty>;
  return (
    <>
      <Table head={["Question", "Times asked", "Still open", "Last asked"]}>
        {rows.map((r, i) => (
          <tr key={i}>
            <td className="max-w-md">{r.question}</td>
            <td className="tabular-nums">{r.times_asked}</td>
            <td className="tabular-nums">{r.open_tickets}</td>
            <td className="whitespace-nowrap text-xs">{dateTimeLabel(r.last_asked_at, CLINIC.timeZone)}</td>
          </tr>
        ))}
      </Table>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        <Link href="/admin/documents" className="font-medium text-teal-700 hover:underline dark:text-teal-400">Upload a document</Link> that answers these.
      </p>
    </>
  );
}
