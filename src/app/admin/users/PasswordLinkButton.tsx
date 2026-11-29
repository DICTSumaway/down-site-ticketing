"use client";

import { useActionState } from "react";
import { passwordLinkAction, type UserActionState } from "./actions";
import { CopyLink } from "./CopyLink";

export function PasswordLinkButton({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<UserActionState, FormData>(passwordLinkAction, {});
  return (
    <div className="flex flex-col gap-2">
      <form action={formAction}>
        <input type="hidden" name="email" value={email} />
        <button disabled={pending} className="btn btn-outline !px-3 !py-1 text-xs">
          {pending ? "Making link…" : "New password link"}
        </button>
      </form>
      {state.error && <p className="alert-error m-0 text-xs">{state.error}</p>}
      {state.link && <CopyLink link={state.link} />}
    </div>
  );
}
