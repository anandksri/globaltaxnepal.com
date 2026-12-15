import type { Metadata } from "next";
import Link from "next/link";
import { DocumentUploadForm } from "../document-forms";
import { documentCategories } from "@/lib/admin/documents";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/admin/auth";

export const metadata: Metadata = { title: "Upload document" };
export const dynamic = "force-dynamic";

export default async function NewDocumentPage() {
  await requirePermission("DOCUMENTS", "CREATE");
  const clients = await prisma.client.findMany({
    where: { isActive: true },
    orderBy: { displayName: "asc" },
    select: { id: true, displayName: true },
  });
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link className="text-sm font-medium text-secondary hover:text-primary" href="/admin/documents">← Documents</Link>
      <section className="border border-border bg-surface p-5 sm:p-7">
        <p className="mb-5 text-sm text-text-secondary">Files are stored privately and can only be accessed by authorized administrators. You can select multiple files at once; each file can be up to 500 MB.</p>
        <DocumentUploadForm categories={documentCategories} clients={clients} />
      </section>
    </div>
  );
}
