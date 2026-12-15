import { DocumentCategory, Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/admin/auth";
import { documentChunkSize, documentUploadLimit } from "@/lib/admin/document-upload";
import { getDocumentFileMetadata } from "@/lib/admin/document-storage";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const schema = z.object({
  uploadId: z.string().uuid(),
  index: z.coerce.number().int().min(0),
  size: z.coerce.number().int().min(1).max(documentUploadLimit),
  title: z.string().trim().max(200),
  category: z.preprocess(
    (value) => (value == null || (typeof value === "string" && value.trim() === "") ? "OTHER" : value),
    z.nativeEnum(DocumentCategory),
  ),
  clientId: z.string().trim().max(191),
  description: z.string().trim().max(1000),
});

class UploadError extends Error {}

export async function POST(request: NextRequest) {
  if (!request.headers.get("origin") || request.headers.get("origin") !== request.nextUrl.origin) {
    return NextResponse.json({ error: "The upload request origin could not be verified." }, { status: 403 });
  }
  const admin = await requirePermission("DOCUMENTS", "CREATE");
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > documentChunkSize + 256 * 1024) {
    return NextResponse.json({ error: "The upload chunk is too large." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "The upload form could not be read." }, { status: 400 });
  }
  const parsed = schema.safeParse(Object.fromEntries(
    ["uploadId", "index", "size", "title", "category", "clientId", "description"].map((key) => [key, formData.get(key)]),
  ));
  if (!parsed.success) {
    return NextResponse.json({ error: "The document details or file size are invalid. The maximum file size is 500 MB." }, { status: 400 });
  }
  const { uploadId, index, size, title, category, clientId, description } = parsed.data;
  const totalChunks = Math.ceil(size / documentChunkSize);
  const file = formData.get("file");
  const expectedSize = Math.min(documentChunkSize, size - index * documentChunkSize);
  if (!(file instanceof File) || index >= totalChunks || file.size !== expectedSize) {
    return NextResponse.json({ error: "The upload chunk is invalid." }, { status: 400 });
  }
  const originalName = file.name.replaceAll("\\", "/").split("/").pop()?.trim() ?? "";
  if (!originalName || originalName.length > 255) {
    return NextResponse.json({ error: "The file name is invalid or too long." }, { status: 400 });
  }
  const documentTitle = title || originalName.replace(/\.[^.]+$/, "").trim().slice(0, 200) || originalName.slice(0, 200);
  const bytes = new Uint8Array(await file.arrayBuffer());

  try {
    if (index === 0) {
      await prisma.documentUpload.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
      await prisma.documentUpload.create({ data: { id: uploadId, userId: admin.id, size } });
    }

    const result = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.documentUpload.updateMany({
        where: { id: uploadId, userId: admin.id, size, nextIndex: index },
        data: { nextIndex: { increment: 1 } },
      });
      if (updated.count !== 1) throw new UploadError("The upload has expired or its chunks are out of order. Please try again.");
      await transaction.documentUploadChunk.create({ data: { uploadId, index, data: bytes } });
      if (index !== totalChunks - 1) return null;

      if (clientId) {
        const client = await transaction.client.findUnique({ where: { id: clientId }, select: { id: true } });
        if (!client) throw new UploadError("The selected client could not be found.");
      }
      const chunks = await transaction.documentUploadChunk.findMany({
        where: { uploadId },
        orderBy: { index: "asc" },
        select: { data: true },
      });
      const contents = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.data)));
      if (chunks.length !== totalChunks || contents.length !== size) throw new UploadError("The upload is incomplete. Please try again.");
      const fileMetadata = getDocumentFileMetadata(originalName, file.type, contents);
      const document = await transaction.document.create({
        data: {
          title: documentTitle, category, clientId: clientId || null, description: description || null,
          originalName,
          storageKey: fileMetadata.storageKey,
          mimeType: fileMetadata.mimeType,
          fileSize: size,
          fileData: contents,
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
          metadata: { title: documentTitle, category, fileSize: size },
        },
      });
      await transaction.documentUpload.delete({ where: { id: uploadId } });
      return document.id;
    }, { timeout: 60000 });
    return NextResponse.json(result ? { id: result } : { success: true }, { status: result ? 201 : 200 });
  } catch (error) {
    if (error instanceof UploadError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return NextResponse.json({ error: "The selected client is no longer available." }, { status: 400 });
    }
    console.error("[admin-documents] Document upload failed.", { name: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "The document could not be saved. Please try again." }, { status: 500 });
  }
}
