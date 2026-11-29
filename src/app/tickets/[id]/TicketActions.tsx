"use client";

import { useActionState, useState } from "react";
import { changeStatusAction, type ActionState } from "../actions";
import { actionsForRole, type Role, type TicketAction, type TicketStatus } from "@/lib/tickets/rules";

const STYLE: Record<TicketAction["key"], string> = {
  acknowledge: "btn-primary",
  start_work: "btn-primary",
  request_closure: "btn-violet",
  approve: "btn-ok",
  reject: "btn-warn",
  cancel: "btn-outline",
};

/**
 * Status buttons. Clicking one opens a small confirm box (with a reason box when required).
 * "Cancel ticket" sits apart from the workflow buttons so it is not clicked by mistake.
 * The parent renders this with key={status}, so it resets after every successful change.
 */
export function TicketActions({ ticketId, status, role }: { ticketId: string; status: TicketStatus; role: Role }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(changeStatusAction, {});
  const [chosen, setChosen] = useState<TicketAction | null>(null);
  // Only the buttons this role may use; the database checks the same rule again.
  const actions = actionsForRole(status, role);
  const workflow = actions.filter((a) => a.key !== "cancel");
  const cancel = actions.find((a) => a.key === "cancel");

  if (actions.length === 0) {
    if (status === "CLOSED" || status === "CANCELLED") {
      return <p className="m-0 text-sm text-muted">No further actions: this ticket is final.</p>;
    }
    if (role === "viewer") return <p className="m-0 text-sm text-muted">Your role is read-only.</p>;
    return null; // closure / review steps are shown by the page itself
  }

  const ring = (a: TicketAction) => (chosen?.key === a.key ? "ring-2 ring-gold ring-offset-2" : "");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {workflow.map((a) => (
          <button key={a.key} type="button" onClick={() => setChosen(a)} className={`btn ${STYLE[a.key]} ${ring(a)}`}>
            {a.label}
          </button>
        ))}
      </div>

      {chosen && (
        <form
          action={formAction}
          className={`space-y-2 rounded-[10px] border border-l-4 p-3 ${
            chosen.key === "cancel" ? "border-bad/40 border-l-bad bg-bad/5" : "border-line border-l-gold bg-soft"
          }`}
        >
          <input type="hidden" name="ticket_id" value={ticketId} />
          <input type="hidden" name="to_status" value={chosen.to} />
          <p className="m-0 font-display font-semibold">Confirm: {chosen.label}?</p>
          <textarea
            name="remarks"
            rows={2}
            maxLength={2000}
            required={chosen.reasonRequired}
            placeholder={chosen.reasonRequired ? "Reason (required)" : "Remarks (optional)"}
            className="input"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="btn btn-primary">
              {pending ? "Saving…" : "Yes, confirm"}
            </button>
            <button type="button" onClick={() => setChosen(null)} className="btn btn-ghost">
              Never mind
            </button>
          </div>
        </form>
      )}

      {state.error && (
        <p role="alert" className="alert-error">
          {state.error}
        </p>
      )}

      {cancel && (
        <div className="border-t border-line pt-3">
          <button
            type="button"
            onClick={() => setChosen(cancel)}
            className={`text-sm font-semibold text-bad underline-offset-2 hover:underline ${ring(cancel)}`}
          >
            Cancel this ticket…
          </button>
          <span className="ml-2 text-xs text-muted">(duplicate, false alarm, wrong site; reason required)</span>
        </div>
      )}
    </div>
  );
}
