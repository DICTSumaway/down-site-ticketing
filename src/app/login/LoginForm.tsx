"use client";

import { useActionState } from "react";
import { signInAction, type AuthState } from "../auth-actions";

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(signInAction, {});

  return (
    <form action={formAction} className="card space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-1">
        <span className="field-label">Email</span>
        <input name="email" type="email" required autoComplete="username" className="input" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="field-label">Password</span>
        <input name="password" type="password" required autoComplete="current-password" className="input" />
      </label>
      {state.error && (
        <p role="alert" className="alert-error">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary w-full justify-center">
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="m-0 text-xs text-muted">Forgot your password? Ask the admin for a new password link.</p>
    </form>
  );
}
