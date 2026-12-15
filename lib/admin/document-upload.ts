export const documentUploadLimit = 500 * 1024 * 1024;
export const documentChunkSize = 3 * 1024 * 1024;
// High enough to cover whole folders (including nested subfolders) selected at once.
export const documentBatchLimit = 200;

type DocumentMetadata = { title: string; category: string; clientId: string; description: string };

async function uploadSingleFile(file: File, metadata: DocumentMetadata) {
  if (file.size === 0) throw new Error("Choose a document file to upload.");
  if (file.size > documentUploadLimit) throw new Error("Each upload must be no larger than 500 MB.");

  const uploadId = crypto.randomUUID();
  const chunks = Math.ceil(file.size / documentChunkSize);
  for (let index = 0; index < chunks; index++) {
    const data = new FormData();
    data.set("title", metadata.title);
    data.set("category", metadata.category);
    data.set("clientId", metadata.clientId);
    data.set("description", metadata.description);
    data.set("uploadId", uploadId);
    data.set("index", String(index));
    data.set("size", String(file.size));
    data.set("file", file.slice(index * documentChunkSize, (index + 1) * documentChunkSize, file.type), file.name);
    const response = await fetch("/admin/documents/upload/chunk", {
      method: "POST",
      body: data,
      credentials: "same-origin",
    });
    const result: unknown = await response.json();
    if (!response.ok || !result || typeof result !== "object") {
      const message = result && typeof result === "object" && "error" in result && typeof result.error === "string"
        ? result.error : "The document could not be uploaded.";
      throw new Error(message);
    }
    if (index === chunks - 1) {
      if (!("id" in result) || typeof result.id !== "string") throw new Error("The document could not be uploaded.");
      return result.id;
    }
  }
  throw new Error("The document could not be uploaded.");
}

export async function uploadDocument(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("Choose a document file to upload.");
  const metadata = {
    title: String(formData.get("title") ?? ""),
    category: String(formData.get("category") ?? ""),
    clientId: String(formData.get("clientId") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
  return uploadSingleFile(file, metadata);
}

// Uploads every file selected under the "file" field, reusing the same metadata for each and
// uploading one at a time so chunks never interleave between files.
export async function uploadDocuments(
  formData: FormData,
  onProgress?: (completed: number, total: number, fileName: string) => void,
) {
  const files = formData.getAll("file").filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (files.length === 0) throw new Error("Choose at least one document file to upload.");
  if (files.length > documentBatchLimit) throw new Error(`Choose no more than ${documentBatchLimit} files at once.`);

  const metadata = {
    title: String(formData.get("title") ?? ""),
    category: String(formData.get("category") ?? ""),
    clientId: String(formData.get("clientId") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
  // A shared title only makes sense for a single file; otherwise each document keeps its own file name.
  const perFileMetadata = files.length > 1 ? { ...metadata, title: "" } : metadata;

  const ids: string[] = [];
  for (const file of files) {
    onProgress?.(ids.length, files.length, file.name);
    ids.push(await uploadSingleFile(file, perFileMetadata));
  }
  onProgress?.(ids.length, files.length, "");
  return ids;
}
