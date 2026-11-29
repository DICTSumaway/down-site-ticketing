"use client";

import { useActionState } from "react";
import { setPasswordAction, type AuthState } from "../../auth-actions";

export function SetPasswordForm() {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(setPasswordAction, {});

  return (
    <form action={formAction} className="card space-y-4">
      <label className="flex flex-col gap-1">
        <span className="field-label">New password</span>
        <input name="password" type="password" required minLength={10} autoComplete="new-password" className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="field-label">Type it again</span>
        <input name="confirm" type="password" required minLength={10} autoComplete="new-password" className="input" />
      </label>
      {state.error && (
        <p role="alert" className="alert-error">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary w-full justify-center">
        {pending ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}
