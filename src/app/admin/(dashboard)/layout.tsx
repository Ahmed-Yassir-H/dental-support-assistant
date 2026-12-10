// Shared frame for every owner page. It reads no session itself (that would
// hold up the whole page); each page checks the owner inside its own Suspense
// boundary, as the Next.js "authentication with Cache Components" guide says.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActiveNav, NavLinks } from "@/components/admin/nav";

export const metadata: Metadata = {
  title: { default: "Dashboard · Demo Dental Clinic", template: "%s · Dashboard" },
  robots: { index: false, follow: false },
};

export default function DashboardLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
      <Suspense fallback={<NavLinks />}>
        <ActiveNav />
      </Suspense>
      <main className="flex flex-col gap-6">{children}</main>
    </div>
  );
}
