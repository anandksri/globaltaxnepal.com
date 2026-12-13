"use client";

import { Upload, X } from "lucide-react";
import { useActionState, useState } from "react";
import type { TaxActionState } from "./actions";
import { adDateToBsDate, todayBsDate } from "@/lib/admin/bikram-sambat";

type BoundAction = (state: TaxActionState, formData: FormData) => Promise<TaxActionState>;
type ClientOption = {
  id: string;
  displayName: string;
  panNumber?: string | null;
  vatRegistered?: boolean;
  vatNumber?: string | null;
};
type DocumentOption = { id: string; title: string; clientId: string | null; originalName: string };
type StaffOption = { id: string; name: string | null; email: string };
type TaxRecordInitial = {
  clientId: string; taxPeriod: string; taxType: string; filingStatus: string;
  filingDate: string; dueDate: string; notes: string; documentIds: string[];
};
type ComplianceInitial = {
  title: string; clientId: string; category: string; description: string; dueDate: string;
  assignedToId: string; status: string; completedAt: string; notes: string; documentIds: string[];
};

function Errors({ state }: { state: TaxActionState }) {
  return (
    <>
      {state.error && <p className="border border-error/30 bg-error/5 px-4 py-3 text-sm text-error" role="alert">{state.error}</p>}
      {state.fieldErrors && Object.entries(state.fieldErrors).map(([field, message]) => (
        <p className="mt-1 text-sm text-error" key={field}>{message}</p>
      ))}
    </>
  );
}

function formatBsDateInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

function DocumentSelect({
  documents,
  initial = [],
}: {
  documents: DocumentOption[];
  initial?: string[];
}) {
  return (
    <div className="sm:col-span-2">
      <label className="form-label" htmlFor="tax-document-ids">Related documents <span className="font-normal text-text-secondary">(optional; select client or company documents)</span></label>
      <select className="form-control min-h-32" defaultValue={initial} id="tax-document-ids" multiple name="documentIds">
        {documents.map((document) => (
          <option key={document.id} value={document.id}>
            {document.title} — {document.originalName}{document.clientId ? "" : " (Company)"}
          </option>
        ))}
      </select>
      {documents.length === 0 && <p className="mt-1 text-xs text-text-secondary">No existing documents are available.</p>}
    </div>
  );
}

export function TaxRecordForm({
  action,
  clients,
  documents,
  initial,
}: {
  action: BoundAction;
  clients: ClientOption[];
  documents: DocumentOption[];
  initial?: TaxRecordInitial;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      <Errors state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="tax-client">Client</label>
          <select className="form-control" defaultValue={initial?.clientId ?? ""} id="tax-client" name="clientId" required>
            <option value="">Select a client</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.displayName}</option>)}
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="tax-period">Tax period / fiscal year</label>
          <input className="form-control" defaultValue={initial?.taxPeriod ?? ""} id="tax-period" maxLength={100} name="taxPeriod" placeholder="Enter applicable period" required />
        </div>
        <div>
          <label className="form-label" htmlFor="tax-type">Tax type</label>
          <input className="form-control" defaultValue={initial?.taxType ?? ""} id="tax-type" maxLength={100} name="taxType" placeholder="Enter applicable tax type" required />
        </div>
        <div>
          <label className="form-label" htmlFor="tax-filing-status">Filing status</label>
          <select className="form-control" defaultValue={initial?.filingStatus ?? "NOT_FILED"} id="tax-filing-status" name="filingStatus" required>
            <option value="NOT_FILED">Not filed</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="FILED">Filed</option>
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="tax-filing-date">Filing date <span className="font-normal text-text-secondary">(optional, BS)</span></label>
          <input className="form-control" defaultValue={adDateToBsDate(initial?.filingDate)} id="tax-filing-date" name="filingDate" placeholder="YYYY-MM-DD" type="text" />
        </div>
        <div>
          <label className="form-label" htmlFor="tax-due-date">Due date <span className="font-normal text-text-secondary">(optional, BS)</span></label>
          <input className="form-control" defaultValue={adDateToBsDate(initial?.dueDate)} id="tax-due-date" name="dueDate" placeholder="YYYY-MM-DD" type="text" />
        </div>
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="tax-notes">Notes <span className="font-normal text-text-secondary">(optional)</span></label>
          <textarea className="form-control min-h-24" defaultValue={initial?.notes ?? ""} id="tax-notes" maxLength={5000} name="notes" />
        </div>
        <DocumentSelect documents={documents} initial={initial?.documentIds} />
      </div>
      <div className="flex justify-end border-t border-border pt-4">
        <button className="button button-primary" disabled={pending} type="submit">{pending ? "Saving…" : "Save tax record"}</button>
      </div>
    </form>
  );
}

export function ComplianceTaskForm({
  action,
  clients,
  staff,
  initial,
}: {
  action: BoundAction;
  clients: Array<Pick<ClientOption, "id" | "displayName">>;
  staff: StaffOption[];
  initial?: ComplianceInitial;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [clientMode, setClientMode] = useState<"company" | "existing" | "manual">(
    initial?.clientId ? "existing" : "company",
  );
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [dueDate, setDueDate] = useState(adDateToBsDate(initial?.dueDate) || todayBsDate());
  const [completedAt, setCompletedAt] = useState(adDateToBsDate(initial?.completedAt));
  return (
    <form action={formAction} className="space-y-5">
      <Errors state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="compliance-title">Task title</label>
          <input className="form-control" defaultValue={initial?.title ?? ""} id="compliance-title" maxLength={200} name="title" required />
        </div>
        <input name="customerMode" type="hidden" value={clientMode === "manual" ? "manual" : "existing"} />
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="compliance-client-mode">Client <span className="font-normal text-text-secondary">(optional)</span></label>
          <select
            className="form-control"
            id="compliance-client-mode"
            onChange={(event) => setClientMode(event.target.value as "company" | "existing" | "manual")}
            value={clientMode}
          >
            <option value="company">Company / no client</option>
            <option value="existing">Existing client</option>
            <option value="manual">Create manual client</option>
          </select>
        </div>
        {clientMode === "existing" && (
          <div className="sm:col-span-2">
            <label className="form-label" htmlFor="compliance-client">Select client</label>
            <select className="form-control" defaultValue={initial?.clientId ?? ""} id="compliance-client" name="clientId" required>
              <option value="">Select a client</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.displayName}</option>)}
            </select>
            {state.fieldErrors?.clientId && <p className="mt-1 text-sm text-error">{state.fieldErrors.clientId}</p>}
          </div>
        )}
        {clientMode === "manual" && (
          <>
            <div>
              <label className="form-label" htmlFor="manual-client-name">Client name</label>
              <input className="form-control" id="manual-client-name" name="manualName" maxLength={200} placeholder="Enter client name" required />
              {state.fieldErrors?.manualName && <p className="mt-1 text-sm text-error">{state.fieldErrors.manualName}</p>}
            </div>
            <div>
              <label className="form-label" htmlFor="manual-client-pan">PAN number <span className="font-normal text-text-secondary">(optional)</span></label>
              <input className="form-control" id="manual-client-pan" name="manualPan" maxLength={20} placeholder="PAN number" />
            </div>
            <div>
              <label className="form-label" htmlFor="manual-client-phone">Phone <span className="font-normal text-text-secondary">(optional)</span></label>
              <input className="form-control" id="manual-client-phone" name="manualPhone" maxLength={40} placeholder="Phone number" />
            </div>
            <div>
              <label className="form-label" htmlFor="manual-client-address">Address <span className="font-normal text-text-secondary">(optional)</span></label>
              <input className="form-control" id="manual-client-address" name="manualAddress" maxLength={500} placeholder="Address" />
            </div>
          </>
        )}
        <div>
          <label className="form-label" htmlFor="compliance-category">Compliance category</label>
          <input className="form-control" defaultValue={initial?.category ?? ""} id="compliance-category" maxLength={100} name="category" placeholder="Enter a category" required />
        </div>
        <div>
          <label className="form-label" htmlFor="compliance-due-date">Due date <span className="font-normal text-text-secondary">(BS)</span></label>
          <input
            className="form-control"
            id="compliance-due-date"
            inputMode="numeric"
            maxLength={10}
            name="dueDate"
            onChange={(event) => setDueDate(formatBsDateInput(event.target.value))}
            pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}"
            placeholder="2083-08-28"
            required
            type="text"
            value={dueDate}
          />
        </div>
        <div>
          <label className="form-label" htmlFor="compliance-assignee">Assign to staff <span className="font-normal text-text-secondary">(required for staff task)</span></label>
          <select className="form-control" defaultValue={initial?.assignedToId ?? ""} id="compliance-assignee" name="assignedToId">
            <option value="">Select a staff member</option>
            {staff.map((user) => <option key={user.id} value={user.id}>{user.name || user.email}</option>)}
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="compliance-status">Status</label>
          <select className="form-control" defaultValue={initial?.status ?? "PENDING"} id="compliance-status" name="status" required>
            <option value="PENDING">Pending</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="COMPLETED">Completed</option>
          </select>
          <p className="mt-1 text-xs text-text-secondary">Overdue is determined from the due date until the task is completed.</p>
        </div>
        <div>
          <label className="form-label" htmlFor="compliance-completed-date">Completion date <span className="font-normal text-text-secondary">(optional, BS)</span></label>
          <input
            className="form-control"
            id="compliance-completed-date"
            inputMode="numeric"
            maxLength={10}
            name="completedAt"
            onChange={(event) => setCompletedAt(formatBsDateInput(event.target.value))}
            pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}"
            placeholder="2083-08-28"
            type="text"
            value={completedAt}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="compliance-description">Description <span className="font-normal text-text-secondary">(optional)</span></label>
          <textarea className="form-control min-h-20" defaultValue={initial?.description ?? ""} id="compliance-description" maxLength={1000} name="description" />
        </div>
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="compliance-notes">Assignment note <span className="font-normal text-text-secondary">(optional, visible to the assigned staff)</span></label>
          <textarea className="form-control min-h-24" defaultValue={initial?.notes ?? ""} id="compliance-notes" maxLength={5000} name="notes" placeholder="Add instructions or context for the assigned staff member" />
        </div>
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="compliance-document">Upload document <span className="font-normal text-text-secondary">(optional)</span></label>
          <div className="flex items-start gap-2">
            <label className="flex min-h-28 flex-1 cursor-pointer flex-col items-center justify-center gap-2 border border-dashed border-secondary/50 bg-surface px-4 py-5 text-center transition-colors hover:border-secondary hover:bg-secondary/5" htmlFor="compliance-document">
              <Upload aria-hidden="true" className="size-5 text-secondary" />
              <span className="break-all text-sm font-medium text-primary">{uploadedFileName || "Click to upload a document"}</span>
              <span className="text-xs text-text-secondary">Any file type, up to 10 MB</span>
              <input
                className="sr-only"
                id="compliance-document"
                name="uploadDocument"
                onChange={(event) => setUploadedFileName(event.currentTarget.files?.[0]?.name ?? "")}
                type="file"
              />
            </label>
            {uploadedFileName && (
              <button
                aria-label="Remove uploaded document"
                className="button button-secondary !px-2.5"
                onClick={() => {
                  const input = document.getElementById("compliance-document") as HTMLInputElement | null;
                  if (input) input.value = "";
                  setUploadedFileName("");
                }}
                type="button"
              >
                <X aria-hidden="true" size={16} />
              </button>
            )}
          </div>
          {state.fieldErrors?.uploadDocument && <p className="mt-1 text-sm text-error">{state.fieldErrors.uploadDocument}</p>}
        </div>
      </div>
      <div className="flex justify-end border-t border-border pt-4">
        <button className="button button-primary" disabled={pending} type="submit">{pending ? "Saving…" : "Save compliance task"}</button>
      </div>
    </form>
  );
}

export function CompleteComplianceTaskForm({ action }: { action: BoundAction }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3">
      {state.error && <p className="text-sm text-error" role="alert">{state.error}</p>}
      <button className="button button-primary" disabled={pending} type="submit">
        {pending ? "Completing…" : "Mark as completed"}
      </button>
    </form>
  );
}

export function DeleteComplianceTaskButton({
  action,
  taskTitle,
}: {
  action: BoundAction;
  taskTitle: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      action={formAction}
      className="inline-flex"
      onSubmit={(event) => {
        if (!window.confirm(`Delete the compliance task "${taskTitle}"? This cannot be undone.`)) {
          event.preventDefault();
        }
      }}
    >
      <button
        aria-label={`Delete compliance task ${taskTitle}`}
        className="inline-flex size-8 items-center justify-center border border-error/30 text-error hover:bg-error/5 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={pending}
        title="Delete task"
        type="submit"
      >
        {pending ? <span aria-hidden="true" className="text-xs">…</span> : <X aria-hidden="true" className="size-4" strokeWidth={2} />}
      </button>
      {state.error && <span className="sr-only" role="alert">{state.error}</span>}
    </form>
  );
}
