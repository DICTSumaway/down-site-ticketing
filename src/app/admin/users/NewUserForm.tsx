"use client";

import { useActionState, useState } from "react";
import { ROLES, type Role } from "@/lib/tickets/rules";
import type { Provider } from "@/lib/tickets/types";
import { createUserAction, type UserActionState } from "./actions";
import { ActivationResults } from "./ActivationButtons";
import { CopyLink } from "./CopyLink";

const LABELS: Record<Role, string> = {
  dict_admin: "DICT Admin: everything, incl. users",
  dict_engineer: "DICT Engineer: open, approve, reject, cancel",
  provider: "Provider: own company's tickets only",
  viewer: "Viewer: read-only (management)",
};

export function NewUserForm({ providers, provinces }: { providers: Provider[]; provinces: string[] }) {
  const [state, formAction, pending] = useActionState<UserActionState, FormData>(createUserAction, {});
  const [role, setRole] = useState<Role>("dict_engineer");

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="card-title">Add a user</h2>
        <div className="card-sub">The account is created right away; the person sets their own password with the emailed link.</div>
      </div>
      <form action={formAction} className="grid gap-4 md:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="field-label">Full name *</span>
          <input name="full_name" required className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">Email *</span>
          <input name="email" type="email" required className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">Role *</span>
          <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} className="input">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        {role === "provider" ? (
          <label className="flex flex-col gap-1">
            <span className="field-label">Provider company *</span>
            <select name="provider_id" required defaultValue="" className="input">
              <option value="" disabled>
                Choose…
              </option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="field-label">Province (optional)</span>
            <select name="province" defaultValue="" className="input">
              <option value="">—</option>
              {provinces.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input type="checkbox" name="send_email" defaultChecked />
          Email the set-password link to them (follows the email mode in Settings; in log mode the link is shown here instead)
        </label>
        <div className="flex items-center gap-3 md:col-span-2">
          <button type="submit" disabled={pending} className="btn btn-primary">
            {pending ? "Creating…" : "Create account"}
          </button>
          {state.message && <span className="text-sm font-semibold text-ok">{state.message}</span>}
        </div>
      </form>
      {state.error && (
        <p role="alert" className="alert-error m-0">
          {state.error}
        </p>
      )}
      {state.link && <CopyLink link={state.link} forEmail={state.forEmail} />}
      <ActivationResults results={state.results} />
    </section>
  );
}
