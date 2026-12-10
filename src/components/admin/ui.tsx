// Small building blocks shared by the dashboard pages, so every page looks
// the same and stays short.
import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {description && <p className="text-sm text-zinc-600 dark:text-zinc-400">{description}</p>}
    </header>
  );
}

export function Loading({ what }: { what: string }) {
  return <p className="text-sm text-zinc-500">Loading {what}…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">{children}</p>;
}

export function StatCard({ label, value, href, hint }: { label: string; value: string | number; href?: string; hint?: string }) {
  const body = (
    <>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </>
  );
  const box = "rounded-xl border border-zinc-200 p-4 dark:border-zinc-800";
  return href ? (
    <Link href={href} className={`${box} hover:border-teal-600`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

const BADGE_COLOURS = {
  teal: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  zinc: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};
export function Badge({ colour = "zinc", children }: { colour?: keyof typeof BADGE_COLOURS; children: ReactNode }) {
  return <span className={`inline-block w-fit whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${BADGE_COLOURS[colour]}`}>{children}</span>;
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-4 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-zinc-200 dark:[&>tr]:border-zinc-800 [&_td]:px-4 [&_td]:py-2 [&_td]:align-top">
          {children}
        </tbody>
      </table>
    </div>
  );
}
