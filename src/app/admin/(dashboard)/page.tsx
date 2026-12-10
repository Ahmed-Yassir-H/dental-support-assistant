// /admin: what needs the owner's attention today.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, Loading, PageHeader, StatCard } from "@/components/admin/ui";
import { listBookings, listTickets, overview } from "@/lib/admin/queries";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { CLINIC } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { dateTimeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="What needs your attention." />
      <Suspense fallback={<Loading what="the overview" />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  const owner = await requireOwnerPage();
  const db = getDb();
  const [counts, tickets, bookings] = await Promise.all([overview(db), listTickets(db), listBookings(db)]);
  const openTickets = tickets.filter((t) => t.status === "open").slice(0, 5);
  const upcoming = bookings.filter((b) => b.status === "confirmed" && new Date(b.starts_at) > new Date()).slice(0, 5);
  const answerRate = counts.replies_7d ? `${Math.round((counts.answered_7d / counts.replies_7d) * 100)}%` : "–";

  return (
    <>
      {!owner.mfaEnabled && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Two-step login is off. <Link href="/admin/security" className="font-medium underline">Turn it on</Link> so a stolen password alone can&apos;t open this dashboard.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="Open tickets" value={counts.open_tickets} href="/admin/tickets" />
        <StatCard label="Upcoming bookings" value={counts.upcoming_bookings} href="/admin/bookings" />
        <StatCard label="Unanswered questions" value={counts.unanswered} href="/admin/unanswered" hint="Gaps in your documents" />
        <StatCard label="Conversations (7 days)" value={counts.conversations_7d} href="/admin/conversations" />
        <StatCard label="Answered (7 days)" value={answerRate} hint="Questions answered from documents" />
        <StatCard label="Documents" value={counts.documents} href="/admin/documents" />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Open tickets</h2>
        {openTickets.length ? (
          <ul className="flex flex-col gap-2">
            {openTickets.map((t) => (
              <li key={t.id} className="flex flex-col gap-1 rounded-xl border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge colour={t.reason === "requested_human" ? "teal" : "amber"}>{t.reason === "requested_human" ? "Asked for a person" : "Not answered"}</Badge>
                  <span className="text-xs text-zinc-500">{dateTimeLabel(t.created_at, CLINIC.timeZone)}</span>
                </div>
                <p>{t.question}</p>
                <p className="text-xs text-zinc-500">{t.contact_email ?? t.contact_phone ?? "No contact details left"}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No open tickets.</Empty>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Next appointments</h2>
        {upcoming.length ? (
          <ul className="flex flex-col gap-2">
            {upcoming.map((b) => (
              <li key={b.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                <span className="font-medium">{dateTimeLabel(b.starts_at, CLINIC.timeZone)}</span>
                <span>{b.service}</span>
                <span className="text-zinc-600 dark:text-zinc-400">{b.customer_name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No upcoming appointments.</Empty>
        )}
      </section>
    </>
  );
}
