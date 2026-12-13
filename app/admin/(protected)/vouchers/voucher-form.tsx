"use client";

import { useActionState, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Download, Printer, RotateCcw, Save } from "lucide-react";
import type { BillingActionState } from "@/app/admin/(protected)/billing/actions";
import { adDateToBsDate, todayBsDate } from "@/lib/admin/bikram-sambat";

type BoundAction = (state: BillingActionState, formData: FormData) => Promise<BillingActionState>;

type ClientOption = {
  id: string;
  displayName: string;
  contactPerson?: string | null;
  phone?: string | null;
  panNumber?: string | null;
  province?: string | null;
  district?: string | null;
  municipality?: string | null;
  wardNumber?: number | null;
  streetAddress?: string | null;
  address?: string | null;
};

type VoucherInitial = {
  voucherDate: string;
  amount: string;
  method: string;
  reference: string;
  voucherNumber?: string;
  clientId?: string;
  description?: string;
  payeeName?: string;
  purpose?: string;
};

export function VoucherForm({
  action,
  kind,
  currencyCode,
  clients = [],
  initial,
}: {
  action: BoundAction;
  kind: "receipt" | "payment";
  currencyCode: string;
  clients?: ClientOption[];
  initial?: VoucherInitial;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [clientId, setClientId] = useState(initial?.clientId ?? "");
  const [amountReceived, setAmountReceived] = useState(initial?.amount ?? "0.00");
  const [useCustomNumber, setUseCustomNumber] = useState(Boolean(initial?.voucherNumber));
  const [customVoucherNumber, setCustomVoucherNumber] = useState(initial?.voucherNumber ?? "");
  const [paymentAmount, setPaymentAmount] = useState(initial?.amount ?? "0.00");
  const [payeeName, setPayeeName] = useState(initial?.payeeName ?? "");
  const [paymentPurpose, setPaymentPurpose] = useState(initial?.purpose ?? "");
  const [paymentMethod, setPaymentMethod] = useState(initial?.method ?? "CASH");
  const [voucherDate, setVoucherDate] = useState(adDateToBsDate(initial?.voucherDate) || todayBsDate());
  const [customerMode, setCustomerMode] = useState<"existing" | "manual">(
    clients.length === 0 || (kind === "payment" && !!initial?.payeeName && !clients.some((client) => client.displayName === initial.payeeName)) ? "manual" : "existing",
  );
  const [manualName, setManualName] = useState("");
  const [manualCompanyName, setManualCompanyName] = useState("");
  const [manualContact, setManualContact] = useState("");
  const [manualAddress, setManualAddress] = useState("");
  const [manualPan, setManualPan] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const selectedClient = clients.find((client) => client.id === clientId);
  const clientAddress = selectedClient
    ? [
        selectedClient.streetAddress || selectedClient.address,
        selectedClient.wardNumber ? `Ward ${selectedClient.wardNumber}` : null,
        selectedClient.municipality,
        selectedClient.district,
        selectedClient.province,
      ].filter(Boolean).join(", ")
    : "";

  function clearForm() {
    formRef.current?.reset();
    setClientId("");
    setAmountReceived("0.00");
    setUseCustomNumber(false);
    setCustomVoucherNumber("");
    setPaymentAmount("0.00");
    setPayeeName("");
    setPaymentPurpose("");
    setPaymentMethod("CASH");
    setVoucherDate(todayBsDate());
    setCustomerMode(clients.length ? "existing" : "manual");
    setManualName("");
    setManualCompanyName("");
    setManualContact("");
    setManualAddress("");
    setManualPan("");
  }

  if (kind === "receipt") {
    return (
      <form action={formAction} className="space-y-7" ref={formRef}>
        {state.error && (
          <p className="border border-error/30 bg-error/5 px-4 py-3 text-sm text-error" role="alert">
            {state.error}
          </p>
        )}

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6" aria-labelledby="receipt-document-details">
          <h2 className="text-lg font-semibold text-primary" id="receipt-document-details">
            <span className="mr-3 text-text-secondary">01</span>Document details
          </h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="voucherDate">Date (BS) <span className="text-error">*</span></label>
              <input
                className="form-control"
                defaultValue={adDateToBsDate(initial?.voucherDate) || todayBsDate()}
                id="voucherDate"
                name="voucherDate"
                required
                type="text"
                placeholder="YYYY-MM-DD"
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <label className="form-label mb-0" htmlFor="customVoucherNumber">Bill number</label>
                {initial?.voucherNumber && (
                  <span className="text-xs text-text-secondary">{initial.voucherNumber}</span>
                )}
              </div>
              {useCustomNumber ? (
                <input
                  className="form-control"
                  id="customVoucherNumber"
                  maxLength={40}
                  name="customVoucherNumber"
                  onChange={(event) => setCustomVoucherNumber(event.target.value)}
                  required
                  value={customVoucherNumber}
                />
              ) : (
                <>
                  <input
                    className="form-control bg-background text-text-secondary"
                    readOnly
                    value={initial?.voucherNumber ?? "Automatically assigned"}
                  />
                  <input name="customVoucherNumber" type="hidden" value="" />
                </>
              )}
              <label className="mt-2 flex items-center gap-2 text-xs text-text-secondary">
                <input
                  checked={useCustomNumber}
                  onChange={(event) => setUseCustomNumber(event.target.checked)}
                  type="checkbox"
                />
                Use a custom bill number
              </label>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6" aria-labelledby="receipt-customer-details">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-primary" id="receipt-customer-details">
              <span className="mr-3 text-text-secondary">01</span>Customer details
            </h2>
            <select
              aria-label="Customer type"
              className="form-control w-auto min-w-44"
              name="customerMode"
              onChange={(event) => setCustomerMode(event.target.value as "existing" | "manual")}
              value={customerMode}
            >
              <option value="existing">Existing customer</option>
              <option value="manual">Add manually</option>
            </select>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor={customerMode === "existing" ? "voucherClient" : "manualVoucherName"}>Name</label>
              {customerMode === "existing" ? (
                <select
                  className="form-control"
                  id="voucherClient"
                  name="clientId"
                  onChange={(event) => setClientId(event.target.value)}
                  required
                  value={clientId}
                >
                  <option value="">Customer name</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>{client.displayName}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="form-control"
                  id="manualVoucherName"
                  name="manualName"
                  maxLength={200}
                  onChange={(event) => setManualName(event.target.value)}
                  placeholder="Customer name"
                  required
                  value={manualName}
                />
              )}
              {(customerMode === "existing" ? state.fieldErrors?.clientId : state.fieldErrors?.manualName) && <p className="form-hint form-hint-error">{customerMode === "existing" ? state.fieldErrors?.clientId : state.fieldErrors?.manualName}</p>}
            </div>
            <div>
              <label className="form-label" htmlFor="receiptCustomerAddress">Address</label>
              {customerMode === "existing" ? (
                <input className="form-control" id="receiptCustomerAddress" placeholder="Street, city" readOnly value={clientAddress} />
              ) : (
                <input className="form-control" id="receiptCustomerAddress" name="manualAddress" maxLength={500} onChange={(event) => setManualAddress(event.target.value)} placeholder="Street, city" value={manualAddress} />
              )}
            </div>
            <div>
              <label className="form-label" htmlFor="receiptCustomerCompany">Company name</label>
              {customerMode === "existing" ? (
                <input className="form-control" id="receiptCustomerCompany" placeholder="Company (optional)" readOnly value={selectedClient?.displayName ?? ""} />
              ) : (
                <input className="form-control" id="receiptCustomerCompany" name="manualCompanyName" maxLength={200} onChange={(event) => setManualCompanyName(event.target.value)} placeholder="Company (optional)" value={manualCompanyName} />
              )}
            </div>
            <div>
              <label className="form-label" htmlFor="receiptCustomerPhone">Contact number</label>
              {customerMode === "existing" ? (
                <input className="form-control" id="receiptCustomerPhone" placeholder="98XXXXXXXX" readOnly value={selectedClient?.phone ?? ""} />
              ) : (
                <input className="form-control" id="receiptCustomerPhone" name="manualContact" maxLength={40} onChange={(event) => setManualContact(event.target.value)} placeholder="98XXXXXXXX" value={manualContact} />
              )}
            </div>
            <div>
              <label className="form-label" htmlFor="receiptCustomerPan">PAN number</label>
              {customerMode === "existing" ? (
                <input className="form-control" id="receiptCustomerPan" placeholder="PAN (optional)" readOnly value={selectedClient?.panNumber ?? ""} />
              ) : (
                <input className="form-control" id="receiptCustomerPan" name="manualPan" maxLength={20} onChange={(event) => setManualPan(event.target.value)} placeholder="PAN (optional)" value={manualPan} />
              )}
            </div>
            {customerMode === "existing" && <div>
              <label className="form-label" htmlFor="receiptCustomerUserId">User ID</label>
              <input className="form-control" id="receiptCustomerUserId" placeholder="Assigned automatically" readOnly value={clientId} />
            </div>}
          </div>
          {customerMode === "existing" && <p className="form-hint mt-3">Customer details are read-only here. Edit them in Client management.</p>}
        </section>

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6" aria-labelledby="receipt-payment-details">
          <h2 className="text-lg font-semibold text-primary" id="receipt-payment-details">
            <span className="mr-3 text-text-secondary">02</span>Payment details
          </h2>
          <p className="form-hint mt-2">To record a payment against a bill, use Record payment on the bill page.</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="voucherAmount">Amount received <span className="text-error">*</span></label>
              <input
                className="form-control"
                id="voucherAmount"
                min="0.01"
                name="amount"
                onChange={(event) => setAmountReceived(event.target.value)}
                required
                step="0.01"
                type="number"
                value={amountReceived}
              />
              {state.fieldErrors?.amount && <p className="form-hint form-hint-error">{state.fieldErrors.amount}</p>}
            </div>
            <div>
              <label className="form-label" htmlFor="voucherMethod">Payment method</label>
              <PaymentMethodSelect initial={initial?.method} />
            </div>
            <div className="sm:col-span-2">
              <label className="form-label" htmlFor="voucherReference">Reference number <span className="font-normal text-text-secondary">(optional)</span></label>
              <input className="form-control" defaultValue={initial?.reference} id="voucherReference" maxLength={100} name="reference" />
            </div>
            <div className="sm:col-span-2">
              <label className="form-label" htmlFor="voucherDescription">Notes or payment remarks <span className="font-normal text-text-secondary">(optional)</span></label>
              <textarea
                className="form-control min-h-24"
                defaultValue={initial?.description}
                id="voucherDescription"
                maxLength={1000}
                name="description"
                placeholder="Add a note for this document"
              />
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button className="button button-primary" disabled={pending} type="submit">
            <Save aria-hidden="true" className="size-4" />
            {pending ? "Saving…" : "Save receipt"}
          </button>
          <button className="button button-secondary" onClick={() => window.print()} type="button">
            <Printer aria-hidden="true" className="size-4" />
            Print
          </button>
          <button className="ml-auto flex min-h-11 items-center gap-2 px-2 text-sm text-text-secondary hover:text-primary" onClick={clearForm} type="button">
            <RotateCcw aria-hidden="true" className="size-4" />
            Clear form
          </button>
        </div>
        <section aria-label="Printable receipt voucher" className="draft-voucher-print print-target border border-border bg-surface p-5">
          <header className="flex items-start justify-between border-b border-border pb-4">
            <div>
              <h2 className="text-xl font-bold text-primary">Global Tax Nepal</h2>
            </div>
            <div className="text-right">
              <h2 className="text-xl font-bold uppercase text-primary">Receipt Voucher</h2>
              <p className="mt-1 text-sm">{(useCustomNumber && customVoucherNumber) || initial?.voucherNumber || "DRAFT"}</p>
            </div>
          </header>
          <dl className="grid gap-4 border-b border-border py-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-text-secondary">Received from</dt>
              <dd className="mt-1 font-semibold">{customerMode === "existing" ? selectedClient?.displayName || "Customer" : manualName || "Customer"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-text-secondary">Voucher date</dt>
              <dd className="mt-1">{voucherDate} BS</dd>
            </div>
          </dl>
          <div className="mt-5 flex justify-end">
            <p className="w-full max-w-sm border-t border-border pt-3 text-lg font-bold">
              <span className="float-left">Amount</span>
              <span className="float-right">{currencyCode} {Number(amountReceived || "0").toFixed(2)}</span>
            </p>
          </div>
          <div className="mt-16 flex justify-end">
            <div className="w-56 border-t border-text pt-2 text-center text-xs text-text-secondary">Authorized signature</div>
          </div>
        </section>
      </form>
    );
  }

  return (
    <div className="grid items-start gap-7 xl:grid-cols-[minmax(0,1fr)_23rem]">
      <form action={formAction} className="space-y-7" ref={formRef}>
        {state.error && (
          <p className="border border-error/30 bg-error/5 px-4 py-3 text-sm text-error" role="alert">
            {state.error}
          </p>
        )}

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6" aria-labelledby="payment-document-details">
          <h2 className="text-lg font-semibold text-primary" id="payment-document-details">
            <span className="mr-3 text-text-secondary">01</span>Document details
          </h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="voucherDate">Date (BS) <span className="text-error">*</span></label>
              <input
                className="form-control"
                id="voucherDate"
                name="voucherDate"
                onChange={(event) => setVoucherDate(event.target.value)}
                required
                type="text"
                placeholder="YYYY-MM-DD"
                value={voucherDate}
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <label className="form-label mb-0" htmlFor="customVoucherNumber">Bill number</label>
                {initial?.voucherNumber && <span className="text-xs text-text-secondary">{initial.voucherNumber}</span>}
              </div>
              {useCustomNumber ? (
                <input
                  className="form-control"
                  id="customVoucherNumber"
                  maxLength={40}
                  name="customVoucherNumber"
                  onChange={(event) => setCustomVoucherNumber(event.target.value)}
                  required
                  value={customVoucherNumber}
                />
              ) : (
                <>
                  <input className="form-control bg-background text-text-secondary" readOnly value={initial?.voucherNumber ?? "Automatically assigned"} />
                  <input name="customVoucherNumber" type="hidden" value="" />
                </>
              )}
              <label className="mt-2 flex items-center gap-2 text-xs text-text-secondary">
                <input
                  checked={useCustomNumber}
                  onChange={(event) => setUseCustomNumber(event.target.checked)}
                  type="checkbox"
                />
                Use a custom bill number
              </label>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6" aria-labelledby="payment-customer-details">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-primary" id="payment-customer-details">
              <span className="mr-3 text-text-secondary">01</span>Customer details
            </h2>
            <select
              aria-label="Customer type"
              className="form-control w-auto min-w-44"
              name="customerMode"
              onChange={(event) => setCustomerMode(event.target.value as "existing" | "manual")}
              value={customerMode}
            >
              <option value="existing">Existing customer</option>
              <option value="manual">Add manually</option>
            </select>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="payeeName">Name</label>
              {customerMode === "existing" ? (
                <select
                  className="form-control"
                  id="payeeName"
                  name="payeeName"
                  onChange={(event) => setPayeeName(event.target.value)}
                  required
                  value={payeeName}
                >
                  <option value="">Customer name</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.displayName}>{client.displayName}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="form-control"
                  id="payeeName"
                  maxLength={200}
                  name="payeeName"
                  onChange={(event) => setPayeeName(event.target.value)}
                  placeholder="Customer name"
                  required
                  value={payeeName}
                />
              )}
              {state.fieldErrors?.payeeName && <p className="form-hint form-hint-error">{state.fieldErrors.payeeName}</p>}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6" aria-labelledby="payment-details">
          <h2 className="text-lg font-semibold text-primary" id="payment-details">
            <span className="mr-3 text-text-secondary">02</span>Payment details
          </h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="voucherAmount">Amount paid <span className="text-error">*</span></label>
              <input
                className="form-control"
                id="voucherAmount"
                min="0.01"
                name="amount"
                onChange={(event) => setPaymentAmount(event.target.value)}
                required
                step="0.01"
                type="number"
                value={paymentAmount}
              />
              {state.fieldErrors?.amount && <p className="form-hint form-hint-error">{state.fieldErrors.amount}</p>}
            </div>
            <div>
              <label className="form-label" htmlFor="voucherMethod">Payment method</label>
              <PaymentMethodSelect
                initial={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="voucherReference">Reference number <span className="font-normal text-text-secondary">(optional)</span></label>
              <input className="form-control" defaultValue={initial?.reference} id="voucherReference" maxLength={100} name="reference" />
            </div>
            <div className="sm:col-span-2">
              <label className="form-label" htmlFor="voucherPurpose">Notes or payment remarks <span className="font-normal text-text-secondary">(optional)</span></label>
              <textarea
                className="form-control min-h-24"
                id="voucherPurpose"
                maxLength={1000}
                name="purpose"
                onChange={(event) => setPaymentPurpose(event.target.value)}
                placeholder="Add a note for this document"
                value={paymentPurpose}
              />
              {state.fieldErrors?.purpose && <p className="form-hint form-hint-error">{state.fieldErrors.purpose}</p>}
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button className="button button-primary" disabled={pending} type="submit">
            <Save aria-hidden="true" className="size-4" />
            {pending ? "Saving…" : "Save payment"}
          </button>
          <button className="button button-secondary" onClick={() => window.print()} type="button">
            <Printer aria-hidden="true" className="size-4" />
            Print
          </button>
          {initial?.voucherNumber && (
            <button className="button button-secondary" disabled type="button">
              <Download aria-hidden="true" className="size-4" />
              Download PDF
            </button>
          )}
          <button className="ml-auto flex min-h-11 items-center gap-2 px-2 text-sm text-text-secondary hover:text-primary" onClick={clearForm} type="button">
            <RotateCcw aria-hidden="true" className="size-4" />
            Clear form
          </button>
        </div>
      </form>

      <aside className="draft-voucher-print print-target sticky top-24">
        <p className="mb-3 text-xs font-medium text-secondary print:hidden">• Live preview</p>
        <div className="border border-border bg-surface p-5 text-xs text-text-secondary">
          <div className="flex items-start justify-between border-b border-border pb-4">
            <div>
              <p className="font-semibold text-primary">GTN</p>
              <p>Global Tax Nepal</p>
              <p>Tax &amp; business services</p>
            </div>
            <div className="text-right">
              <p className="text-[0.65rem]">Payment Voucher</p>
            </div>
          </div>
          <div className="mt-4 flex justify-between gap-3">
            <span className="text-right">Document no.<br />{(useCustomNumber && customVoucherNumber) || initial?.voucherNumber || "Automatically assigned"}</span>
          </div>
          <p className="mt-1 text-right">Date (BS)<br />{voucherDate || "-"}</p>
          <div className="mt-5 border-b border-border pb-3">
            <p>Billed to</p>
            <p className="mt-1 font-semibold text-primary">{payeeName || "Customer name"}</p>
          </div>
          <div className="mt-5 border border-dashed border-border bg-background px-4 py-10 text-center">
            <p className="text-[0.65rem]">Payment paid</p>
            <p className="mt-1 text-lg font-semibold text-primary">{currencyCode} {Number(paymentAmount || "0").toFixed(2)}</p>
          </div>
          <div className="mt-12 flex justify-between gap-6 border-t border-border pt-3">
            <span>Received by</span>
            <span>Authorized signature</span>
          </div>
          <p className="mt-8 text-center">Thank you for your business.</p>
        </div>
      </aside>
    </div>
  );
}

function PaymentMethodSelect({
  initial,
  onChange,
}: {
  initial?: string;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
}) {
  return (
    <select
      className="form-control"
      defaultValue={initial ?? "CASH"}
      id="voucherMethod"
      name="method"
      onChange={onChange}
      required
    >
      <option value="CASH">Cash</option>
      <option value="BANK_TRANSFER">Bank transfer</option>
      <option value="CHEQUE">Cheque</option>
      <option value="DIGITAL_WALLET">Digital wallet</option>
      <option value="OTHER">Other</option>
    </select>
  );
}
