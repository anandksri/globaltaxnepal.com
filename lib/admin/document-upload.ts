export const documentUploadLimit = 50 * 1024 * 1024;
export const documentChunkSize = 3 * 1024 * 1024;

export async function uploadDocument(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Choose a document file to upload.");
  if (file.size > documentUploadLimit) throw new Error("The upload must be no larger than 50 MB.");

  const uploadId = crypto.randomUUID();
  const chunks = Math.ceil(file.size / documentChunkSize);
  for (let index = 0; index < chunks; index++) {
    const data = new FormData();
    for (const field of ["title", "category", "clientId", "description"]) {
      data.set(field, formData.get(field) ?? "");
    }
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
