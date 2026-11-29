"use client";

import { useActionState } from "react";
import { sendQueuedNowAction, type EmailActionState } from "./actions";

export function SendNowButton() {
  const [state, action, pending] = useActionState<EmailActionState>(sendQueuedNowAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button disabled={pending} className="btn btn-primary">
        {pending ? "Sending…" : "Send queued now"}
      </button>
      {state.error && <span className="alert-error">{state.error}</span>}
      {state.ok && <span className="text-sm font-semibold text-ok">✓ {state.ok}</span>}
    </form>
  );
}
