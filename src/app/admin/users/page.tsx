import { requireRole, ROLE_LABELS } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { listProviders, listProvinces } from "@/lib/tickets/queries";
import type { Role } from "@/lib/tickets/rules";
import { formatManila } from "@/lib/time";
import { setActiveAction } from "./actions";
import { NewUserForm } from "./NewUserForm";
import { PasswordLinkButton } from "./PasswordLinkButton";

export const instant = false;

type ProfileRow = {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  province: string | null;
  active: boolean;
  created_at: string;
  provider: { name: string } | null;
};

const ROLE_PILL: Record<Role, string> = {
  dict_admin: "p-bad",
  dict_engineer: "p-info",
  provider: "p-warn",
  viewer: "p-mut",
};

export default async function UsersPage() {
  const me = await requireRole(["dict_admin"]);
  const supabase = await createSupabaseServer();
  const [{ data, error }, providers, provinces] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, role, province, active, created_at, provider:providers ( name )")
      .order("role")
      .order("full_name")
      .returns<ProfileRow[]>(),
    listProviders(),
    listProvinces(),
  ]);
  if (error) throw new Error(error.message);
  const users = data ?? [];

  return (
    <div className="space-y-5">
      <div className="page-top">
        <span className="badge">FPIAP · DICT REGION 3</span>
        <h1>Users</h1>
        <p>
          Accounts are invite-only. Add a person, then copy the one-time link and send it to them yourself. No email
          is sent by the system.
        </p>
      </div>

      <NewUserForm providers={providers} provinces={provinces} />

      <section className="card">
        <h2 className="card-title">All users ({users.length})</h2>
        <div className="card-sub">
          &quot;New password link&quot; also works as a password reset. A deactivated user cannot sign in or see any data.
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Company / province</th>
                <th>Status</th>
                <th>Added</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.active ? "" : "opacity-60"}>
                  <td className="font-display font-semibold">{u.full_name}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className={`pill ${ROLE_PILL[u.role]}`}>{ROLE_LABELS[u.role]}</span>
                  </td>
                  <td>{u.provider?.name ?? u.province ?? "—"}</td>
                  <td>{u.active ? <span className="pill p-ok">Active</span> : <span className="pill p-mut">Inactive</span>}</td>
                  <td className="whitespace-nowrap">{formatManila(u.created_at)}</td>
                  <td>
                    <div className="flex flex-wrap items-start gap-2">
                      {u.active && <PasswordLinkButton email={u.email} />}
                      {u.id !== me.id && (
                        <form action={setActiveAction}>
                          <input type="hidden" name="user_id" value={u.id} />
                          <input type="hidden" name="active" value={u.active ? "false" : "true"} />
                          <button className="btn btn-ghost !px-3 !py-1 text-xs">
                            {u.active ? "Deactivate" : "Reactivate"}
                          </button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
