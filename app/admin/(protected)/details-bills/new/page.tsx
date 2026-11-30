import type { Metadata } from "next";
import Link from "next/link";
import { createDetailsBill } from "../actions";
import { DetailsBillForm } from "../details-bill-form";
import { requirePermission } from "@/lib/admin/auth";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Create details bill" };
export const dynamic = "force-dynamic";

export default async function NewDetailsBillPage() {
  await requirePermission("BILLING", "CREATE");
  const clients = await prisma.client.findMany({
    where: { isActive: true },
    orderBy: { displayName: "asc" },
    select: {
        id: true,
        displayName: true,
        contactPerson: true,
        phone: true,
        email: true,
        panNumber: true,
        vatRegistered: true,
        vatNumber: true,
        province: true,
        district: true,
        municipality: true,
        wardNumber: true,
        streetAddress: true,
        address: true,
    },
  });
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link className="text-sm font-medium text-secondary hover:text-primary" href="/admin/details-bills">← All details bills</Link>
        <section className="border border-border bg-surface p-5 sm:p-7">
          <DetailsBillForm
            action={createDetailsBill}
            clients={clients}
            today={new Date().toISOString().slice(0, 10)}
          />
        </section>
    </div>
  );
}
