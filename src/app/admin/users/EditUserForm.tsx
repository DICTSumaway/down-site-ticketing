"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ROLES, type Role } from "@/lib/tickets/rules";
import type { Provider } from "@/lib/tickets/types";
import { updateUserAction } from "./actions";

type U = { id: string; full_name: string; email: string; role: Role; provider_id: string | null; province: string | null };

export function EditUserForm({ user, providers, provinces }: { user: U; providers: Provider[]; provinces: string[] }) {
  const [state, action, pending] = useActionState(updateUserAction, {});
  const [role, setRole] = useState<Role>(user.role);
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="card-title">Edit {user.email}</h2>
        <div className="card-sub">
          <Link href="/admin/users" className="link">
            Close
          </Link>
        </div>
      </div>
      <form action={action} className="grid gap-4 md:grid-cols-2">
        <input type="hidden" name="id" value={user.id} />
        <label className="flex flex-col gap-1">
          <span className="field-label">Full name *</span>
          <input name="full_name" defaultValue={user.full_name} required className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">Role *</span>
          <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} className="input">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {role === "provider" ? (
          <label className="flex flex-col gap-1">
            <span className="field-label">Provider company *</span>
            <select name="provider_id" defaultValue={user.provider_id ?? ""} required className="input">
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
            <select name="province" defaultValue={user.province ?? ""} className="input">
              <option value="">—</option>
              {provinces.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        )}
        <div className="flex items-center gap-3 md:col-span-2">
          <button disabled={pending} className="btn btn-primary">
            {pending ? "Saving…" : "Save"}
          </button>
          {state.error && <span className="alert-error">{state.error}</span>}
          {state.ok && <span className="text-sm font-semibold text-ok">✓ {state.ok}</span>}
        </div>
      </form>
    </section>
  );
}
