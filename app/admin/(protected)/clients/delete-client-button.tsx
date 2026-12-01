"use client";

import { useActionState } from "react";

export function DeleteClientButton({
  action,
  clientName,
  compact = false,
}: {
  action: (
    state: { error?: string },
    formData: FormData,
  ) => Promise<{ error?: string }>;
  clientName: string;
  compact?: boolean;
}) {
  const [state, formAction, isPending] = useActionState(action, {});

  return (
    <form
      action={formAction}
      className={compact ? "shrink-0" : undefined}
      onSubmit={(event) => {
        if (!window.confirm(`Permanently delete "${clientName}" and its linked bills, payments, receipts, income, tax records, office registers, monthly data, tasks and documents? Shared documents and tasks will be kept. This cannot be undone.`)) {
          event.preventDefault();
        }
      }}
    >
      <button
        aria-label={`Permanently delete ${clientName}`}
        className={compact
          ? "inline-flex min-h-10 items-center whitespace-nowrap text-sm font-medium text-error hover:underline disabled:cursor-not-allowed disabled:opacity-60"
          : "inline-flex min-h-10 items-center justify-center border border-error/40 px-3 text-sm font-medium text-error transition-colors duration-200 ease-out hover:bg-error/5 disabled:cursor-not-allowed disabled:opacity-60"}
        disabled={isPending}
        type="submit"
      >
        {isPending ? "Deleting…" : compact ? "Delete" : "Delete permanently"}
      </button>
      {state.error && (
        <p className="mt-2 max-w-48 whitespace-normal text-sm text-error" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
