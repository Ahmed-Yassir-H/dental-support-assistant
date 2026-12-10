import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, Loading, PageHeader, Table } from "@/components/admin/ui";
import { listConversations } from "@/lib/admin/queries";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { CLINIC } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { dateTimeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Conversations" };

export default function ConversationsPage() {
  return (
    <>
      <PageHeader title="Conversations" description="Every chat with the assistant, newest first. Customers are anonymous." />
      <Suspense fallback={<Loading what="conversations" />}>
        <Conversations />
      </Suspense>
    </>
  );
}

async function Conversations() {
  await requireOwnerPage();
  const rows = await listConversations(getDb());
  if (!rows.length) return <Empty>No conversations yet.</Empty>;
  return (
    <Table head={["Last message", "First question", "Messages", ""]}>
      {rows.map((c) => (
        <tr key={c.id}>
          <td className="whitespace-nowrap">{dateTimeLabel(c.last_message_at, CLINIC.timeZone)}</td>
          <td className="max-w-md">
            <Link href={`/admin/conversations/${c.id}`} className="hover:underline">
              {c.first_question ?? "(no question)"}
            </Link>
          </td>
          <td>{c.messages}</td>
          <td className="flex flex-wrap gap-1">
            {c.open_tickets > 0 && <Badge colour="amber">{c.open_tickets} open ticket{c.open_tickets > 1 ? "s" : ""}</Badge>}
            {c.bookings > 0 && <Badge colour="teal">booked</Badge>}
          </td>
        </tr>
      ))}
    </Table>
  );
}
