"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "../actions";

/**
 * Approve / reject buttons used for both closure requests and exclusions (DICT only).
 * Reject needs a reason. The parent passes the matching server action and hidden id field.
 */
export function ReviewForm({
  action,
  idField,
  id,
  ticketId,
  approveLabel,
  rejectLabel,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  idField: "request_id" | "exclusion_id";
  id: string;
  ticketId: string;
  approveLabel: string;
  rejectLabel: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setMode("approve")} className={`btn btn-ok ${mode === "approve" ? "ring-2 ring-gold ring-offset-2" : ""}`}>
          {approveLabel}
        </button>
        <button type="button" onClick={() => setMode("reject")} className={`btn btn-warn ${mode === "reject" ? "ring-2 ring-gold ring-offset-2" : ""}`}>
          {rejectLabel}
        </button>
      </div>
      {mode && (
        <form action={formAction} className="space-y-2 rounded-[10px] border border-l-4 border-line border-l-gold bg-soft p-3">
          <input type="hidden" name={idField} value={id} />
          <input type="hidden" name="ticket_id" value={ticketId} />
          <input type="hidden" name="decision" value={mode} />
          <p className="m-0 font-display font-semibold">
            Confirm: {mode === "approve" ? approveLabel : rejectLabel}?
          </p>
          <textarea
            name="reason"
            rows={2}
            maxLength={2000}
            required={mode === "reject"}
            placeholder={mode === "reject" ? "Reason (required, the provider will see it)" : "Remarks (optional)"}
            className="input"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="btn btn-primary">
              {pending ? "Saving…" : "Yes, confirm"}
            </button>
            <button type="button" onClick={() => setMode(null)} className="btn btn-ghost">
              Never mind
            </button>
          </div>
        </form>
      )}
      {state.error && (
        <p role="alert" className="alert-error m-0">
          {state.error}
        </p>
      )}
    </div>
  );
}
