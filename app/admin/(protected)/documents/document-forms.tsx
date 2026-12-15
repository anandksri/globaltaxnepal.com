"use client";

import { X } from "lucide-react";
import { useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { documentBatchLimit, uploadDocuments } from "@/lib/admin/document-upload";
import type { DocumentActionState } from "./actions";

type CategoryOption = { value: string; label: string };
type ClientOption = { id: string; displayName: string };
type MetadataAction = (
  state: DocumentActionState,
  formData: FormData,
) => Promise<DocumentActionState>;

type DocumentValues = {
  title: string;
  category: string;
  clientId: string;
  description: string;
};

// Files keep no stable identity across pickers, so track each selection by name, size and
// modified time to merge new picks with what is already queued and to drop exact duplicates.
function fileKey(file: File) {
  const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return `${relativePath || file.name}:${file.size}:${file.lastModified}`;
}

export function DocumentUploadForm({
  categories,
  clients,
}: {
  categories: readonly CategoryOption[];
  clients: ClientOption[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setSelectedFiles((current) => {
      const existingKeys = new Set(current.map(fileKey));
      const additions = Array.from(list).filter((file) => !existingKeys.has(fileKey(file)));
      const combined = [...current, ...additions];
      if (combined.length > documentBatchLimit) {
        setError(`You can select up to ${documentBatchLimit} files at once. Remove some before adding more.`);
        return combined.slice(0, documentBatchLimit);
      }
      setError("");
      return combined;
    });
  }

  function removeFile(key: string) {
    setSelectedFiles((current) => current.filter((file) => fileKey(file) !== key));
  }

  async function submit(formData: FormData) {
    if (selectedFiles.length === 0) {
      setError("Choose at least one document file to upload.");
      return;
    }
    setPending(true);
    setError("");
    setProgress("");
    const uploadData = new FormData();
    for (const field of ["title", "category", "clientId", "description"]) {
      uploadData.set(field, formData.get(field) ?? "");
    }
    for (const file of selectedFiles) uploadData.append("file", file);
    try {
      const ids = await uploadDocuments(uploadData, (completed, total, fileName) => {
        setProgress(
          completed < total
            ? `Uploading file ${completed + 1} of ${total}: ${fileName}…`
            : `Uploaded ${total} ${total === 1 ? "file" : "files"}.`,
        );
      });
      router.push(ids.length === 1 ? `/admin/documents/${ids[0]}` : "/admin/documents");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "The upload could not be completed. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form action={submit} className="space-y-5">
      {error && <p className="border border-error/30 bg-error/5 px-4 py-3 text-sm text-error" role="alert">{error}</p>}
      {pending && progress && <p className="border border-border bg-background px-4 py-3 text-sm text-text-secondary" role="status">{progress}</p>}
      <MetadataFields categories={categories} clients={clients} titleDisabled={selectedFiles.length > 1} />
      <div>
        <span className="form-label">
          Files <span className="font-normal text-text-secondary">(any file type; up to 500 MB each, {documentBatchLimit} files at a time)</span>
        </span>
        <p className="form-hint mb-2">
          "Add folder" uploads every file inside the chosen folder, including subfolders. Use "Add files" or "Add folder" again to queue more folders before uploading them all together.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="button button-secondary" onClick={() => filesInputRef.current?.click()} type="button">Add files</button>
          <button className="button button-secondary" onClick={() => folderInputRef.current?.click()} type="button">Add folder</button>
          {selectedFiles.length > 0 && (
            <button className="button button-secondary" onClick={() => setSelectedFiles([])} type="button">Clear all</button>
          )}
        </div>
        <input
          hidden
          multiple
          onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }}
          ref={filesInputRef}
          type="file"
        />
        <input
          hidden
          multiple
          onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }}
          ref={(element) => {
            folderInputRef.current = element;
            // webkitdirectory/directory have no typed React props, so set them imperatively.
            element?.setAttribute("webkitdirectory", "");
            element?.setAttribute("directory", "");
          }}
          type="file"
        />
        {selectedFiles.length > 0 && (
          <ul className="mt-3 divide-y divide-border border border-border">
            {selectedFiles.map((file) => {
              const key = fileKey(file);
              const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
              return (
                <li className="flex items-center justify-between gap-2 px-3 py-2 text-sm" key={key}>
                  <span className="min-w-0 flex-1 truncate" title={relativePath || file.name}>{relativePath || file.name}</span>
                  <button
                    aria-label={`Remove ${file.name}`}
                    className="button button-secondary !px-2.5"
                    onClick={() => removeFile(key)}
                    type="button"
                  >
                    <X aria-hidden="true" size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {selectedFiles.length > 1 && (
          <p className="form-hint">{selectedFiles.length} files selected. Each will be saved as its own document using its file name as the title.</p>
        )}
      </div>
      <div className="flex justify-end border-t border-border pt-4">
        <button className="button button-primary" disabled={pending || selectedFiles.length === 0} type="submit">{pending ? "Uploading…" : "Upload document"}</button>
      </div>
    </form>
  );
}

export function DocumentMetadataForm({
  action,
  categories,
  clients,
  initial,
}: {
  action: MetadataAction;
  categories: readonly CategoryOption[];
  clients: ClientOption[];
  initial: DocumentValues;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      {state.error && <p className="border border-error/30 bg-error/5 px-4 py-3 text-sm text-error" role="alert">{state.error}</p>}
      <MetadataFields categories={categories} clients={clients} initial={initial} fieldErrors={state.fieldErrors} />
      <div className="flex justify-end border-t border-border pt-4">
        <button className="button button-primary" disabled={pending} type="submit">{pending ? "Saving…" : "Save details"}</button>
      </div>
    </form>
  );
}

function MetadataFields({
  categories,
  clients,
  initial,
  fieldErrors = {},
  titleDisabled = false,
}: {
  categories: readonly CategoryOption[];
  clients: ClientOption[];
  initial?: DocumentValues;
  fieldErrors?: Record<string, string>;
  titleDisabled?: boolean;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [category, setCategory] = useState(initial?.category ?? "");
  const [clientId, setClientId] = useState(initial?.clientId ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className="form-label" htmlFor="document-title">
          Document title{" "}
          <span className="font-normal text-text-secondary">
            {titleDisabled ? "(ignored when uploading multiple files; each uses its file name)" : "(optional, defaults to the file name)"}
          </span>
        </label>
        <input className="form-control" disabled={titleDisabled} id="document-title" maxLength={200} name="title" onChange={(event) => setTitle(event.target.value)} value={titleDisabled ? "" : title} />
        {fieldErrors.title && <p className="form-hint form-hint-error">{fieldErrors.title}</p>}
      </div>
      <div>
        <label className="form-label" htmlFor="document-category">Category <span className="font-normal text-text-secondary">(optional)</span></label>
        <select className="form-control" id="document-category" name="category" onChange={(event) => setCategory(event.target.value)} value={category}>
          <option value="">Other</option>
          {categories.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {fieldErrors.category && <p className="form-hint form-hint-error">{fieldErrors.category}</p>}
      </div>
      <div className="sm:col-span-2">
        <label className="form-label" htmlFor="document-client">Linked client <span className="font-normal text-text-secondary">(optional)</span></label>
        <select className="form-control" id="document-client" name="clientId" onChange={(event) => setClientId(event.target.value)} value={clientId}>
          <option value="">No client selected</option>
          {clients.map((client) => <option key={client.id} value={client.id}>{client.displayName}</option>)}
        </select>
        {fieldErrors.clientId && <p className="form-hint form-hint-error">{fieldErrors.clientId}</p>}
      </div>
      <div className="sm:col-span-2">
        <label className="form-label" htmlFor="document-description">Description <span className="font-normal text-text-secondary">(optional)</span></label>
        <textarea className="form-control min-h-24" id="document-description" maxLength={1000} name="description" onChange={(event) => setDescription(event.target.value)} value={description} />
        {fieldErrors.description && <p className="form-hint form-hint-error">{fieldErrors.description}</p>}
      </div>
    </div>
  );
}
