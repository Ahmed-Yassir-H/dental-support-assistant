"use client";
// The dashboard's navigation, with the current page highlighted, and Sign out.
//
// The highlight needs the current URL (usePathname). For pages with a dynamic
// part, like /admin/conversations/[id], the URL is only known per request, so
// Next.js needs that part inside <Suspense>. The layout shows NavLinks with no
// highlight instantly, then swaps in ActiveNav.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/conversations", label: "Conversations" },
  { href: "/admin/tickets", label: "Tickets" },
  { href: "/admin/bookings", label: "Bookings" },
  { href: "/admin/unanswered", label: "Unanswered" },
  { href: "/admin/documents", label: "Documents" },
  { href: "/admin/security", label: "Security" },
];

export function NavLinks({ pathname }: { pathname?: string }) {
  const router = useRouter();

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <nav aria-label="Owner dashboard" className="flex flex-wrap items-center gap-1 border-b border-zinc-200 pb-3 dark:border-zinc-800">
      <span className="mr-3 text-sm font-semibold text-teal-700 dark:text-teal-400">Demo Dental Clinic</span>
      {LINKS.map((link) => {
        const active = pathname !== undefined && (link.href === "/admin" ? pathname === "/admin" : pathname.startsWith(link.href));
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-md px-2.5 py-1 text-sm ${
              active ? "bg-zinc-100 font-medium dark:bg-zinc-800" : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
      <button type="button" onClick={signOut} className="ml-auto rounded-md px-2.5 py-1 text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
        Sign out
      </button>
    </nav>
  );
}

export function ActiveNav() {
  return <NavLinks pathname={usePathname()} />;
}
