"use client";

import { useActionState, useState } from "react";
import type { ActivationResult } from "@/lib/email/account";
import {
  createProviderLoginsAction,
  resendActivationAction,
  resendAllActivationAction,
  type UserActionState,
} from "./actions";
import { CopyLink } from "./CopyLink";

const OUTCOME: Record<ActivationResult["outcome"], { pill: string; text: string }> = {
  emailed: { pill: "p-ok", text: "Emailed" },
  redirected: { pill: "p-info", text: "Sent to test address" },
  link_only: { pill: "p-warn", text: "Not emailed: copy link" },
  failed: { pill: "p-bad", text: "Failed" },
};

/** What happened for each person: emailed, or a link to copy. */
export function ActivationResults({ results }: { results?: ActivationResult[] }) {
  if (!results?.length) return null;
  return (
    <ul className="m-0 list-none space-y-2 p-0">
      {results.map((r) => (
        <li key={r.email} className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`pill ${OUTCOME[r.outcome].pill}`}>{OUTCOME[r.outcome].text}</span>
            <b>{r.email}</b>
            {r.note && <span className="text-muted">{r.note}</span>}
          </div>
          {r.link && r.outcome !== "emailed" && <CopyLink link={r.link} forEmail={r.email} />}
        </li>
      ))}
    </ul>
  );
}

function Feedback({ state }: { state: UserActionState }) {
  return (
    <>
      {state.error && <p className="alert-error m-0 text-xs">{state.error}</p>}
      {state.message && <p className="m-0 text-sm font-semibold text-ok">{state.message}</p>}
      <ActivationResults results={state.results} />
    </>
  );
}

/** A small panel under a table button showing its result, so the table row stays compact. */
export function ResultPopover({ state, children }: { state: object; children: React.ReactNode }) {
  const [closedFor, setClosedFor] = useState<object | null>(null);
  if (closedFor === state) return null;
  return (
    <div className="absolute top-full right-0 z-10 mt-1.5 w-[380px] max-w-[85vw] space-y-2 rounded-[12px] border border-line bg-white p-3 text-left whitespace-normal shadow-lg">
      <button
        type="button"
        aria-label="Close"
        onClick={() => setClosedFor(state)}
        className="float-right -mt-1 -mr-1 rounded px-1.5 text-lg leading-none text-muted hover:bg-soft"
      >
        ×
      </button>
      {children}
    </div>
  );
}

const hasResult = (s: UserActionState) => Boolean(s.error || s.message || s.link || s.results?.length);

/** Per-user button, shown while the person has not activated their account. */
export function ResendActivationButton({ userId }: { userId: string }) {
  const [state, formAction, pending] = useActionState<UserActionState, FormData>(resendActivationAction, {});
  return (
    <div className="relative">
      <form action={formAction}>
        <input type="hidden" name="user_id" value={userId} />
        <button disabled={pending} title="Email a new set-password link" className="btn btn-primary !px-2.5 !py-1 text-xs whitespace-nowrap">
          {pending ? "Sending…" : "Resend email"}
        </button>
      </form>
      {hasResult(state) && (
        <ResultPopover state={state}>
          <Feedback state={state} />
        </ResultPopover>
      )}
    </div>
  );
}

export function ResendAllButton({ count }: { count: number }) {
  const [state, formAction, pending] = useActionState<UserActionState, FormData>(resendAllActivationAction, {});
  return (
    <div className="space-y-3">
      <form
        action={formAction}
        onSubmit={(e) => {
          if (!confirm(`Send a new activation email to all ${count} user(s) who have not activated yet?`)) e.preventDefault();
        }}
      >
        <button disabled={pending || count === 0} className="btn btn-primary">
          {pending ? "Sending…" : `Resend activation email to all not activated (${count})`}
        </button>
      </form>
      <Feedback state={state} />
    </div>
  );
}

export function ProviderLoginsButton({ missing }: { missing: number }) {
  const [state, formAction, pending] = useActionState<UserActionState, FormData>(createProviderLoginsAction, {});
  return (
    <div className="space-y-3">
      <form
        action={formAction}
        onSubmit={(e) => {
          if (!confirm(`Create ${missing} provider login(s) and email each person their set-password link?`)) e.preventDefault();
        }}
      >
        <button disabled={pending || missing === 0} className="btn btn-primary">
          {pending ? "Creating and emailing…" : `Create logins & email links (${missing})`}
        </button>
      </form>
      <Feedback state={state} />
    </div>
  );
}
