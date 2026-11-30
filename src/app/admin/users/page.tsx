import Link from "next/link";
import { requireRole, ROLE_LABELS } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { listProviders, listProvinces } from "@/lib/tickets/queries";
import type { Role } from "@/lib/tickets/rules";
import { formatManila } from "@/lib/time";
import { effectiveAccountEmailMode } from "@/lib/email/account";
import { notActivatedIds } from "@/lib/users-admin";
import { setActiveAction } from "./actions";
import { ResendActivationButton, ResendAllButton } from "./ActivationButtons";
import { EditUserForm } from "./EditUserForm";
import { NewUserForm } from "./NewUserForm";
import { PasswordLinkButton } from "./PasswordLinkButton";

export const instant = false;

type ProfileRow = {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  province: string | null;
  provider_id: string | null;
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

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const sp = await searchParams;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const me = await requireRole(["dict_admin"]);
  const supabase = await createSupabaseServer();
  const [{ data, error }, providers, provinces] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, role, province, provider_id, active, created_at, provider:providers ( name )")
      .order("role")
      .order("full_name")
      .returns<ProfileRow[]>(),
    listProviders(),
    listProvinces(),
  ]);
  const [pending, emailMode] = await Promise.all([notActivatedIds(), effectiveAccountEmailMode()]);
  if (error) throw new Error(error.message);
  const users = data ?? [];
  const editUser = users.find((u) => u.id === editId) ?? null;
  const notActivated = users.filter((u) => u.active && pending.has(u.id));
  const modeText =
    emailMode.mode === "live" && emailMode.smtp
      ? "LIVE: activation emails go to the person."
      : emailMode.mode === "redirect" && emailMode.smtp
        ? `REDIRECT: activation emails go only to the test address (${emailMode.testAddress || "not set"}).`
        : emailMode.smtp
          ? "LOG: nothing is emailed; the link is shown on screen for you to copy and send."
          : "Email is not set up on this server (SMTP): the link is shown on screen for you to copy and send.";

  return (
    <div className="space-y-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <div className="page-top">
        <span className="badge">FPIAP · DICT Region 3</span>
        <h1>Users</h1>
        <p>
          Accounts are invite-only. When you add a person, the system emails them a one-time link to set their
          password. Email now: <b>{modeText}</b>
        </p>
      </div>

      {editUser ? (
        <EditUserForm key={editUser.id} user={editUser} providers={providers} provinces={provinces} />
      ) : (
        <NewUserForm providers={providers} provinces={provinces} />
      )}

      <section className="card space-y-3">
        <div>
          <h2 className="card-title">Not activated yet ({notActivated.length})</h2>
          <div className="card-sub">
            Active users who have never signed in (they have not used their set-password link). A new email makes their
            older link stop working.
          </div>
        </div>
        <ResendAllButton count={notActivated.length} />
      </section>

      <section className="card">
        <h2 className="card-title">All users ({users.length})</h2>
        <div className="card-sub">
          &quot;New password link&quot; also works as a password reset. A deactivated user cannot sign in or see any data.
        </div>
        <div className="tbl-wrap lg:!overflow-visible">
          <table className="tbl">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Company / province</th>
                <th>Status</th>
                <th>Added</th>
                <th className="text-right">Actions</th>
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
                  <td>
                    {!u.active ? (
                      <span className="pill p-mut">Inactive</span>
                    ) : pending.has(u.id) ? (
                      <span className="pill p-warn">Not activated</span>
                    ) : (
                      <span className="pill p-ok">Active</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">{formatManila(u.created_at)}</td>
                  <td>
                    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <Link href={`/admin/users?edit=${u.id}`} className="btn btn-ghost !px-2.5 !py-1 text-xs">
                        Edit
                      </Link>
                      {u.active && pending.has(u.id) && <ResendActivationButton userId={u.id} />}
                      {u.active && <PasswordLinkButton email={u.email} />}
                      {u.id !== me.id && (
                        <form action={setActiveAction}>
                          <input type="hidden" name="user_id" value={u.id} />
                          <input type="hidden" name="active" value={u.active ? "false" : "true"} />
                          <button className="btn btn-ghost !px-2.5 !py-1 text-xs">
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
