"use client";

import { useActionState, useState } from "react";
import { changeStatusAction, type ActionState } from "../actions";
import { availableActions, type TicketAction, type TicketStatus } from "@/lib/tickets/rules";

const STYLE: Record<TicketAction["key"], string> = {
  acknowledge: "bg-blue-700 text-white hover:bg-blue-800",
  start_work: "bg-blue-700 text-white hover:bg-blue-800",
  request_closure: "bg-violet-700 text-white hover:bg-violet-800",
  approve: "bg-green-700 text-white hover:bg-green-800",
  reject: "bg-amber-600 text-white hover:bg-amber-700",
  cancel: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100",
};

/**
 * Status buttons. Clicking one opens a small confirm box (with a reason box when required).
 * The parent renders this with key={status}, so it resets after every successful change.
 */
export function TicketActions({ ticketId, status }: { ticketId: string; status: TicketStatus }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(changeStatusAction, {});
  const [chosen, setChosen] = useState<TicketAction | null>(null);
  const actions = availableActions(status);

  if (actions.length === 0) {
    return <p className="text-sm text-slate-500">No further actions: this ticket is final.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => setChosen(a)}
            className={`rounded-md px-3 py-2 text-sm font-medium ${STYLE[a.key]} ${
              chosen?.key === a.key ? "ring-2 ring-offset-1 ring-slate-500" : ""
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>

      {chosen && (
        <form action={formAction} className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <input type="hidden" name="ticket_id" value={ticketId} />
          <input type="hidden" name="to_status" value={chosen.to} />
          <p className="text-sm font-medium">Confirm: {chosen.label}?</p>
          <textarea
            name="remarks"
            rows={2}
            maxLength={2000}
            required={chosen.reasonRequired}
            placeholder={chosen.reasonRequired ? "Reason (required)" : "Remarks (optional)"}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
            >
              {pending ? "Saving…" : "Yes, confirm"}
            </button>
            <button
              type="button"
              onClick={() => setChosen(null)}
              className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-200"
            >
              Never mind
            </button>
          </div>
        </form>
      )}

      {state.error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {state.error}
        </p>
      )}
    </div>
  );
}
