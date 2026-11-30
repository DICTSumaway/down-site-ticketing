import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { saveProviderAction } from "../master-actions";
import { ActiveBox, Field, SaveForm } from "../SaveForm";

export const instant = false;

type P = {
  id: string;
  name: string;
  short_code: string;
  noc_email: string | null;
  account_manager_email: string | null;
  management_email: string | null;
  phone: string | null;
  active: boolean;
};

export default async function ProvidersPage({ searchParams }: PageProps<"/admin/providers">) {
  await requireRole(["dict_admin"]);
  const sp = await searchParams;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const supabase = await createSupabaseServer();
  const [{ data }, { data: siteRows }] = await Promise.all([
    supabase.from("providers").select("*").order("name"),
    supabase.from("sites").select("provider_id").eq("active", true),
  ]);
  const providers = (data ?? []) as P[];
  const siteCount = new Map<string, number>();
  for (const s of siteRows ?? []) siteCount.set(s.provider_id, (siteCount.get(s.provider_id) ?? 0) + 1);
  const edit = providers.find((p) => p.id === editId) ?? null;

  return (
    <div className="space-y-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <div className="page-top">
        <span className="badge">ADMIN</span>
        <h1>Providers</h1>
        <p>ISPs and service providers. The three email addresses receive the escalation emails (SPEC Section 4).</p>
      </div>

      <section className="card">
        <h2 className="card-title">{edit ? `Edit ${edit.name}` : "Add a provider"}</h2>
        <div className="card-sub">{edit ? <Link href="/admin/providers" className="link">Cancel editing, add a new one instead</Link> : "Short code: capital letters/digits, shown in lists (e.g. ITBS)."}</div>
        <SaveForm key={edit?.id ?? "new"} action={saveProviderAction} submitLabel={edit ? "Save changes" : "Add provider"}>
          <input type="hidden" name="id" value={edit?.id ?? ""} />
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Name" name="name" defaultValue={edit?.name} required />
            <Field label="Short code" name="short_code" defaultValue={edit?.short_code} required />
            <Field label="Phone" name="phone" defaultValue={edit?.phone} />
            <Field label="NOC email (L1)" name="noc_email" type="email" defaultValue={edit?.noc_email} />
            <Field label="Account manager email (L2)" name="account_manager_email" type="email" defaultValue={edit?.account_manager_email} />
            <Field label="Management email (L3)" name="management_email" type="email" defaultValue={edit?.management_email} />
          </div>
          <ActiveBox defaultChecked={edit?.active ?? true} />
        </SaveForm>
      </section>

      <section className="card">
        <h2 className="card-title">All providers ({providers.length})</h2>
        <div className="card-sub">A missing email shows up as &quot;no address configured&quot; in the Email log.</div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Name</th>
                <th>Code</th>
                <th>NOC</th>
                <th>Account manager</th>
                <th>Management</th>
                <th className="text-right">Active sites</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {providers.map((p) => (
                <tr key={p.id} className={p.active ? "" : "opacity-60"}>
                  <td className="font-display font-semibold">{p.name}</td>
                  <td className="font-mono text-xs">{p.short_code}</td>
                  <td className="text-xs">{p.noc_email ?? <span className="text-warn">missing</span>}</td>
                  <td className="text-xs">{p.account_manager_email ?? <span className="text-warn">missing</span>}</td>
                  <td className="text-xs">{p.management_email ?? <span className="text-warn">missing</span>}</td>
                  <td className="text-right">{siteCount.get(p.id) ?? 0}</td>
                  <td>{p.active ? <span className="pill p-ok">Active</span> : <span className="pill p-mut">Inactive</span>}</td>
                  <td>
                    <Link href={`/admin/providers?edit=${p.id}`} className="link text-sm">
                      Edit
                    </Link>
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
