"use client";

import { useActionState } from "react";
import type { SaveState } from "./master-actions";

/** Small wrapper: a form posting to a save action, with a result line under it. */
export function SaveForm({
  action,
  children,
  submitLabel,
  className = "",
}: {
  action: (prev: SaveState, fd: FormData) => Promise<SaveState>;
  children: React.ReactNode;
  submitLabel: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState<SaveState, FormData>(action, {});
  return (
    <form action={formAction} className={`space-y-4 ${className}`}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="btn btn-primary">
          {pending ? "Saving…" : submitLabel}
        </button>
        {state.error && (
          <span role="alert" className="alert-error">
            {state.error}
          </span>
        )}
        {state.ok && <span className="text-sm font-semibold text-ok">✓ {state.ok}</span>}
      </div>
    </form>
  );
}

export function Field({
  label,
  name,
  defaultValue,
  required,
  type = "text",
  placeholder,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  required?: boolean;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="field-label">
        {label}
        {required && <span className="text-bad"> *</span>}
      </span>
      <input name={name} type={type} defaultValue={defaultValue ?? ""} required={required} placeholder={placeholder} className="input" />
    </label>
  );
}

export function ActiveBox({ defaultChecked }: { defaultChecked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name="active" defaultChecked={defaultChecked} />
      Active (unticked = hidden from new tickets, kept for history)
    </label>
  );
}
