"use server";

import { DocumentCategory, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/admin/auth";
import { clientIdSchema, getClientFormData } from "@/lib/admin/clients";
import {
  maxDocumentSize,
  getDocumentFileMetadata,
  removeStoredDocument,
} from "@/lib/admin/document-storage";
import { prisma } from "@/lib/prisma";
import { normalizeDateInput } from "@/lib/admin/bikram-sambat";

export type ClientActionState = {
  error?: string;
  fieldErrors?: Record<string, string>;
};

function getFieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const fieldErrors: Record<string, string> = {};

  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !fieldErrors[field]) {
      fieldErrors[field] = issue.message;
    }
  }

  return fieldErrors;
}

const optionalDocumentText = (max: number) =>
  z.preprocess(
    (value) => (value == null || (typeof value === "string" && value.trim() === "") ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const clientDocumentSchema = z.object({
  title: optionalDocumentText(200),
  category: z.nativeEnum(DocumentCategory),
  date: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === ""
      ? undefined
      : typeof value === "string"
      ? normalizeDateInput(value)
      : value),
    z.iso.date().optional(),
  ),
});
const clientDocumentNoteSchema = z.object({
  note: optionalDocumentText(1000),
});

function getClientData(data: NonNullable<ReturnType<typeof getClientFormData>["data"]>) {
  return {
    type: data.type,
    displayName: data.displayName,
    contactPerson: data.contactPerson ?? null,
    email: data.email ?? null,
    phone: data.phone ?? null,
    additionalContactName: data.additionalContactName ?? null,
    additionalContactMobile: data.additionalContactMobile ?? null,
    additionalContactAddress: data.additionalContactAddress ?? null,
    additionalContactFirmName: data.additionalContactFirmName ?? null,
    province: data.province ?? null,
    district: data.district ?? null,
    municipality: data.municipality ?? null,
    wardNumber: data.wardNumber ?? null,
    streetAddress: data.streetAddress ?? null,
    panNumber: data.panNumber ?? null,
    vatRegistered: data.vatRegistered,
    vatNumber: data.vatNumber ?? null,
    registrationDate: data.registrationDate
      ? new Date(`${data.registrationDate}T00:00:00.000Z`)
      : null,
    notes: data.notes ?? null,
    isActive: data.isActive,
  };
}

export async function createClient(
  _previousState: ClientActionState,
  formData: FormData,
): Promise<ClientActionState> {
  const admin = await requirePermission("CLIENTS", "CREATE");
  const parsed = getClientFormData(formData);

  if (!parsed.success) {
    return {
      error: "Review the highlighted fields and try again.",
      fieldErrors: getFieldErrors(parsed.error.issues),
    };
  }

  const parsedDocumentNote = clientDocumentNoteSchema.safeParse({
    note: formData.get("documentNote"),
  });
  if (!parsedDocumentNote.success) {
    return {
      error: "Review the highlighted document fields and try again.",
      fieldErrors: { documentNote: "Document notes must be 1,000 characters or fewer." },
    };
  }

  const fileValues = formData.getAll("documentFiles");
  const titleValues = formData.getAll("documentTitles");
  const categoryValues = formData.getAll("documentCategories");
  const dateValues = formData.getAll("documentDates");
  if (
    fileValues.length !== titleValues.length ||
    fileValues.length !== categoryValues.length ||
    fileValues.length !== dateValues.length ||
    fileValues.some((value) => !(value instanceof File) && value !== "") ||
    titleValues.some((value) => typeof value !== "string") ||
    categoryValues.some((value) => typeof value !== "string") ||
    dateValues.some((value) => typeof value !== "string")
  ) {
    return {
      error: "Review the document details and try again.",
      fieldErrors: { documentMetadata: "The document fields are invalid." },
    };
  }
  const parsedDocumentRows = z.array(clientDocumentSchema).safeParse(
    titleValues.map((title, index) => ({
      title,
      category: categoryValues[index],
      date: dateValues[index],
    })),
  );
  if (!parsedDocumentRows.success) {
    return {
      error: "Review the document details and try again.",
      fieldErrors: { documentMetadata: "Enter a valid document name, type, and date." },
    };
  }
  const documentRows = fileValues
    .flatMap((value, index) =>
      value instanceof File
        ? [{ file: value, metadata: parsedDocumentRows.data[index] }]
        : [],
    )
    .filter(({ file }) => file.name !== "");
  if (documentRows.length > 10) {
    return {
      error: "You can upload up to 10 documents at a time.",
      fieldErrors: { documentFile: "Choose no more than 10 documents." },
    };
  }
  if (documentRows.reduce((total, { file }) => total + file.size, 0) > maxDocumentSize) {
    return {
      error: "The total size of all documents must be no larger than 10 MB.",
      fieldErrors: { documentFile: "The total upload size must be no larger than 10 MB." },
    };
  }
  if (documentRows.length > 0) {
    await requirePermission("DOCUMENTS", "CREATE");
  }

  const uploadedDocuments: Array<{
    title: string;
    note: string | null;
    category: DocumentCategory;
    documentDate: Date | null;
    originalName: string;
    storageKey: string;
    mimeType: string;
    bytes: Buffer;
  }> = [];
  for (const { file, metadata } of documentRows) {
    if (file.size === 0) {
      return {
        error: "Choose a non-empty document file.",
        fieldErrors: { documentFile: "The selected file is empty." },
      };
    }
    if (file.size > maxDocumentSize) {
      return {
        error: "The document must be no larger than 10 MB.",
        fieldErrors: { documentFile: "The document must be no larger than 10 MB." },
      };
    }

    const originalName = file.name.replaceAll("\\", "/").split("/").pop()?.trim() ?? "";
    if (!originalName || originalName.length > 255) {
      return {
        error: "The document file name is invalid or too long.",
        fieldErrors: { documentFile: "The file name is invalid or too long." },
      };
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const fileMetadata = getDocumentFileMetadata(originalName, file.type, bytes);

    const defaultTitle =
      originalName.replace(/\.[^.]+$/, "").trim().slice(0, 200) ||
      originalName.slice(0, 200);
    uploadedDocuments.push({
      title: metadata.title ?? defaultTitle,
      note: parsedDocumentNote.data.note ?? null,
      category: metadata.category,
      documentDate: metadata.date
        ? new Date(`${metadata.date}T00:00:00.000Z`)
        : null,
      originalName,
      storageKey: fileMetadata.storageKey,
      mimeType: fileMetadata.mimeType,
      bytes,
    });
  }

  let clientId: string;

  try {
    const client = await prisma.$transaction(async (transaction) => {
      const created = await transaction.client.create({
        data: getClientData(parsed.data),
        select: { id: true },
      });

      for (const uploadedDocument of uploadedDocuments) {
        const document = await transaction.document.create({
          data: {
            title: uploadedDocument.title,
            category: uploadedDocument.category,
            description: uploadedDocument.note,
            documentDate: uploadedDocument.documentDate,
            clientId: created.id,
            originalName: uploadedDocument.originalName,
            storageKey: uploadedDocument.storageKey,
            mimeType: uploadedDocument.mimeType,
            fileSize: uploadedDocument.bytes.byteLength,
            fileData: Uint8Array.from(uploadedDocument.bytes),
            uploadedById: admin.id,
          },
          select: { id: true },
        });

        await transaction.activityLog.create({
          data: {
            actorId: admin.id,
            action: "DOCUMENT_UPLOADED",
            targetType: "Document",
            targetId: document.id,
            metadata: {
              title: uploadedDocument.title,
              category: uploadedDocument.category,
              fileSize: uploadedDocument.bytes.byteLength,
            },
          },
        });
      }

      await transaction.activityLog.create({
        data: {
          actorId: admin.id,
          action: "CLIENT_CREATED",
          targetType: "Client",
          targetId: created.id,
        },
      });

      return created;
    });
    clientId = client.id;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        error: "A client with this PAN number already exists.",
        fieldErrors: { panNumber: "This PAN number is already assigned to a client." },
      };
    }

    console.error("[admin-clients] Client creation failed.", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return { error: "The client could not be saved. Please try again." };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/clients");
  redirect(`/admin/clients/${clientId}`);
}

export async function updateClient(
  clientId: string,
  _previousState: ClientActionState,
  formData: FormData,
): Promise<ClientActionState> {
  const admin = await requirePermission("CLIENTS", "EDIT");
  const validId = clientIdSchema.safeParse(clientId);

  if (!validId.success) {
    return { error: "This client record could not be found." };
  }

  const parsed = getClientFormData(formData);
  if (!parsed.success) {
    return {
      error: "Review the highlighted fields and try again.",
      fieldErrors: getFieldErrors(parsed.error.issues),
    };
  }

  try {
    const updateResult = await prisma.$transaction(async (transaction) => {
      const current = await transaction.client.findUnique({
        where: { id: validId.data },
        select: { isActive: true },
      });

      if (!current) {
        return "missing" as const;
      }

      if (current.isActive && !parsed.data.isActive) {
        return "confirm-deactivation" as const;
      }

      await transaction.client.update({
        where: { id: validId.data },
        data: getClientData(parsed.data),
      });

      await transaction.activityLog.create({
        data: {
          actorId: admin.id,
          action: "CLIENT_UPDATED",
          targetType: "Client",
          targetId: validId.data,
        },
      });

      return "updated" as const;
    });

    if (updateResult === "missing") {
      return { error: "This client record could not be found." };
    }

    if (updateResult === "confirm-deactivation") {
      return {
        error: "Use the Deactivate action from the client details page to confirm this change.",
      };
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return {
          error: "A client with this PAN number already exists.",
          fieldErrors: {
            panNumber: "This PAN number is already assigned to a client.",
          },
        };
      }

      if (error.code === "P2025") {
        return { error: "This client record could not be found." };
      }
    }

    console.error("[admin-clients] Client update failed.", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return { error: "The client could not be updated. Please try again." };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/clients");
  revalidatePath(`/admin/clients/${validId.data}`);
  redirect(`/admin/clients/${validId.data}`);
}

export async function deleteClient(
  clientId: string,
  _previousState: { error?: string },
  _formData: FormData,
): Promise<{ error?: string }> {
  const admin = await requirePermission("CLIENTS", "DELETE");
  const validId = clientIdSchema.safeParse(clientId);

  if (!validId.success) {
    return { error: "This client record could not be found." };
  }

  let storageKeys: string[] = [];
  try {
    storageKeys = await prisma.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Client" WHERE id = ${validId.data} FOR UPDATE
      `;
      if (!locked.length) throw new Error("CLIENT_NOT_FOUND");

      const client = await transaction.client.findUniqueOrThrow({
        where: { id: validId.data },
        select: {
          _count: {
            select: {
              bills: true, receiptVouchers: true, incomeRecords: true, documents: true,
              taxRecords: true, complianceTasks: true, officeRegisters: true,
            },
          },
        },
      });
      const relatedIncomeCount = await transaction.incomeRecord.count({
        where: {
          OR: [
            { clientId: validId.data },
            { sourcePayment: { bill: { clientId: validId.data } } },
            { sourceReceiptVoucher: { clientId: validId.data } },
          ],
        },
      });
      const requiredModules = [
        [client._count.bills, "BILLING"],
        [client._count.receiptVouchers, "VOUCHERS"],
        [relatedIncomeCount, "ACCOUNTS"],
        [client._count.documents, "DOCUMENTS"],
        [client._count.taxRecords + client._count.complianceTasks, "TAX"],
        [client._count.officeRegisters, "STUDENTS"],
      ] as const;
      const missing = requiredModules.find(([count, module]) =>
        count > 0 && admin.roleName !== "SUPER_ADMIN" &&
        !admin.permissions.some((permission) => permission.module === module && permission.action === "DELETE"),
      );
      if (missing) throw new Error(`MISSING_DELETE_PERMISSION:${missing[1]}`);

      await transaction.incomeRecord.deleteMany({
        where: {
          OR: [
            { clientId: validId.data },
            { clientId: null, sourcePayment: { bill: { clientId: validId.data } } },
            { clientId: null, sourceReceiptVoucher: { clientId: validId.data } },
          ],
        },
      });
      await transaction.payment.deleteMany({ where: { bill: { clientId: validId.data } } });
      await transaction.bill.deleteMany({ where: { clientId: validId.data } });
      await transaction.receiptVoucher.deleteMany({ where: { clientId: validId.data } });
      await transaction.clientTaxRecord.deleteMany({ where: { clientId: validId.data } });
      await transaction.officeRegister.deleteMany({ where: { clientId: validId.data } });
      await transaction.clientMonthlyData.deleteMany({ where: { clientId: validId.data } });

      const tasks = await transaction.complianceTask.findMany({
        where: { clientId: validId.data, officeRegisters: { none: {} } },
        select: { id: true },
      });
      const taskIds = tasks.map((task) => task.id);
      await transaction.notification.deleteMany({ where: { taskId: { in: taskIds } } });
      await transaction.complianceTask.deleteMany({ where: { id: { in: taskIds } } });

      const documents = await transaction.document.findMany({
        where: {
          clientId: validId.data,
          taxRecordLinks: { none: {} },
          complianceLinks: { none: {} },
          officeRegisters: { none: {} },
          monthlyDataLinks: { none: {} },
          manualMonthlyLinks: { none: {} },
        },
        select: { id: true },
      });
      const documentIds = documents.map((document) => document.id);
      const storedFiles = documentIds.length
        ? await transaction.$queryRaw<Array<{ storageKey: string }>>`
            SELECT "storageKey" FROM "Document"
            WHERE id IN (${Prisma.join(documentIds)}) AND "fileData" IS NULL
          `
        : [];
      await transaction.document.deleteMany({ where: { id: { in: documentIds } } });
      await transaction.client.delete({ where: { id: validId.data } });
      await transaction.activityLog.create({
        data: {
          actorId: admin.id,
          action: "CLIENT_DELETED",
          targetType: "Client",
          targetId: validId.data,
          metadata: { privateFileKeys: storedFiles.map((file) => file.storageKey) },
        },
      });
      return storedFiles.map((file) => file.storageKey);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000 });
  } catch (error) {
    if (error instanceof Error && error.message === "CLIENT_NOT_FOUND") {
      return { error: "This client record could not be found." };
    }
    if (error instanceof Error && error.message.startsWith("MISSING_DELETE_PERMISSION:")) {
      return { error: `You need delete permission for ${error.message.split(":")[1]} to remove this client's linked records.` };
    }
    console.error("[admin-clients] Client deletion failed.", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return { error: "The client could not be deleted. Please try again." };
  }

  const failedFiles: string[] = [];
  for (const storageKey of storageKeys) {
    try {
      await removeStoredDocument(storageKey);
    } catch (error) {
      failedFiles.push(storageKey);
      console.error("[admin-clients] Deleted client's private document cleanup failed.", {
        storageKey, name: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }
  revalidatePath("/admin", "layout");
  if (failedFiles.length) {
    return { error: "The client was deleted, but some private files could not be removed. Contact your system administrator." };
  }
  redirect("/admin/clients");
}
