// /admin/documents: the owner's knowledge base. The assistant answers only
// from what is uploaded here.
import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading, PageHeader } from "@/components/admin/ui";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { getDb } from "@/lib/db";
import { listDocuments } from "@/lib/documents/ingest";
import { EnvError } from "@/lib/env";
import { DeleteButton } from "./delete-button";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage() {
  return (
    <>
      <PageHeader title="Documents" description="The assistant answers only from these. Deleting one removes it from answers at once." />
      {/* Everything that needs the session or the database streams in inside Suspense. */}
      <Suspense fallback={<Loading what="documents" />}>
        <OwnerOnly>
          <UploadForm />
          <DocumentList />
        </OwnerOnly>
      </Suspense>
    </>
  );
}

async function OwnerOnly({ children }: { children: React.ReactNode }) {
  await requireOwnerPage();
  return <>{children}</>;
}

async function DocumentList() {

  let documents;
  try {
    documents = await listDocuments(getDb());
  } catch (error) {
    // 42P01 = "table does not exist": connected, but migrations haven't run.
    const noTables = (error as { code?: string }).code === "42P01";
    const message =
      error instanceof EnvError
        ? "The database isn't connected yet: set DATABASE_URL in .env.local."
        : noTables
          ? "The database has no tables yet: run npm run db:migrate."
          : "Couldn't load documents from the database.";
    if (!(error instanceof EnvError) && !noTables) console.error(error);
    return <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{message}</p>;
  }

  if (!documents.length) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">No documents yet. Upload the clinic&apos;s information to get started.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th className="px-4 py-2 font-medium">Name</th>
            <th className="px-4 py-2 font-medium">Type</th>
            <th className="px-4 py-2 font-medium">Passages</th>
            <th className="px-4 py-2 font-medium">Uploaded</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {documents.map((doc) => (
            <tr key={doc.id} className="border-t border-zinc-200 dark:border-zinc-800">
              <td className="max-w-64 truncate px-4 py-2" title={doc.filename}>{doc.filename}</td>
              <td className="px-4 py-2 uppercase">{doc.file_type}</td>
              <td className="px-4 py-2">{doc.chunk_count}</td>
              <td className="px-4 py-2 whitespace-nowrap">
                {new Date(doc.uploaded_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
              </td>
              <td className="px-4 py-2 text-right">
                <DeleteButton id={doc.id} filename={doc.filename} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
