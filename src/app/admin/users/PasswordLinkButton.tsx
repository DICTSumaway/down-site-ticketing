"use client";

import { useActionState } from "react";
import { passwordLinkAction, type UserActionState } from "./actions";
import { ResultPopover } from "./ActivationButtons";
import { CopyLink } from "./CopyLink";

export function PasswordLinkButton({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<UserActionState, FormData>(passwordLinkAction, {});
  return (
    <div className="relative">
      <form action={formAction}>
        <input type="hidden" name="email" value={email} />
        <button disabled={pending} title="Make a one-time set-password link to copy (no email sent)" className="btn btn-outline !px-2.5 !py-1 text-xs whitespace-nowrap">
          {pending ? "Making…" : "Password link"}
        </button>
      </form>
      {(state.error || state.link) && (
        <ResultPopover state={state}>
          {state.error && <p className="alert-error m-0 text-xs">{state.error}</p>}
          {state.link && <CopyLink link={state.link} />}
        </ResultPopover>
      )}
    </div>
  );
}
