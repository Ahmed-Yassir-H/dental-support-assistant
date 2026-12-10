import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/components/admin/action-button";
import { Badge, Empty, Loading, PageHeader, Table } from "@/components/admin/ui";
import { listBookings } from "@/lib/admin/queries";
import { referenceFor } from "@/lib/bookings/service";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { CLINIC } from "@/lib/clinic";
import { getDb } from "@/lib/db";
import { dateTimeLabel } from "@/lib/time";

export const metadata: Metadata = { title: "Bookings" };

export default function BookingsPage() {
  return (
    <>
      <PageHeader title="Bookings" description={`Upcoming appointments first. Times are clinic time (${CLINIC.timeZone}).`} />
      <Suspense fallback={<Loading what="bookings" />}>
        <Bookings />
      </Suspense>
    </>
  );
}

async function Bookings() {
  await requireOwnerPage();
  const bookings = await listBookings(getDb());
  if (!bookings.length) return <Empty>No bookings yet.</Empty>;
  const now = new Date();
  return (
    <Table head={["When", "Treatment", "Patient", "Contact", "Ref", "Status"]}>
      {bookings.map((b) => {
        const upcoming = b.status === "confirmed" && new Date(b.starts_at) > now;
        return (
          <tr key={b.id} className={upcoming ? "" : "text-zinc-500"}>
            <td className="whitespace-nowrap">{dateTimeLabel(b.starts_at, CLINIC.timeZone)}</td>
            <td>{b.service}</td>
            <td>{b.customer_name}</td>
            <td className="text-xs">
              {b.customer_email && <a href={`mailto:${b.customer_email}`} className="text-teal-700 hover:underline dark:text-teal-400">{b.customer_email}</a>}
              {b.customer_phone && <p>{b.customer_phone}</p>}
            </td>
            <td className="font-mono text-xs">{referenceFor(b.id)}</td>
            <td>
              {upcoming ? (
                <div className="flex items-center gap-2">
                  <Badge colour="teal">Confirmed</Badge>
                  <ActionButton
                    url={`/api/admin/bookings/${b.id}`}
                    label="Cancel"
                    tone="red"
                    confirm={`Cancel ${b.customer_name}'s ${b.service} on ${dateTimeLabel(b.starts_at, CLINIC.timeZone)}? The time becomes free again. Remember to tell the patient.`}
                  />
                </div>
              ) : (
                <Badge>{b.status === "cancelled" ? "Cancelled" : "Past"}</Badge>
              )}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}
