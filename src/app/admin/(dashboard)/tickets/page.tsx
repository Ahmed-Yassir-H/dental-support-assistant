import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionButton } from "@/components/admin/action-button";
import { Badge, Empty, Loading, PageHeader, Table } from "@/components/admin/ui";
import { listTickets } from "@/lib/admin/queries";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { CLINIC } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { dateTimeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Tickets" };

export default function TicketsPage() {
  return (
    <>
      <PageHeader title="Tickets" description="Questions the assistant handed to you: ones it couldn't answer, and people who asked for a person." />
      <Suspense fallback={<Loading what="tickets" />}>
        <Tickets />
      </Suspense>
    </>
  );
}

async function Tickets() {
  await requireOwnerPage();
  const tickets = await listTickets(getDb());
  if (!tickets.length) return <Empty>No tickets yet.</Empty>;
  return (
    <Table head={["Question", "Why", "Contact", "Opened", "Status"]}>
      {tickets.map((t) => (
        <tr key={t.id}>
          <td className="min-w-48 max-w-sm">
            <Link href={`/admin/conversations/${t.conversation_id}`} className="hover:underline">
              {t.question}
            </Link>
            {t.owner_note && <p className="mt-1 text-xs text-zinc-500">Note: {t.owner_note}</p>}
          </td>
          <td>
            <Badge colour={t.reason === "requested_human" ? "teal" : "amber"}>{t.reason === "requested_human" ? "Asked for a person" : "Not answered"}</Badge>
          </td>
          <td className="text-xs">
            {t.contact_name && <p>{t.contact_name}</p>}
            {t.contact_email && <a href={`mailto:${t.contact_email}`} className="text-teal-700 hover:underline dark:text-teal-400">{t.contact_email}</a>}
            {t.contact_phone && <p>{t.contact_phone}</p>}
            {!t.contact_email && !t.contact_phone && <span className="text-zinc-500">None left</span>}
          </td>
          <td className="whitespace-nowrap text-xs">{dateTimeLabel(t.created_at, CLINIC.timeZone)}</td>
          <td>
            {t.status === "open" ? (
              <ActionButton url={`/api/admin/tickets/${t.id}`} label="Resolve" askNote="Optional note (e.g. 'Called back, booked a check-up'):" />
            ) : (
              <Badge>Resolved</Badge>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}
