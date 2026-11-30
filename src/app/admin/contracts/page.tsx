import Link from "next/link";
import { PROGRAMS } from "@/lib/admin/site-import";
import { requireRole } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { saveContractAction } from "../master-actions";
import { ActiveBox, Field, SaveForm } from "../SaveForm";

export const instant = false;

type C = {
  id: string;
  name: string;
  program: string;
  provider_id: string;
  start_date: string | null;
  end_date: string | null;
  active: boolean;
  provider: { name: string; short_code: string } | null;
};

export default async function ContractsPage({ searchParams }: PageProps<"/admin/contracts">) {
  await requireRole(["dict_admin"]);
  const sp = await searchParams;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const supabase = await createSupabaseServer();
  const [{ data }, { data: provs }, { data: siteRows }] = await Promise.all([
    supabase.from("contracts").select("*, provider:providers ( name, short_code )").order("name"),
    supabase.from("providers").select("id, name").order("name"),
    supabase.from("sites").select("contract_id").eq("active", true),
  ]);
  const contracts = (data ?? []) as C[];
  const siteCount = new Map<string, number>();
  for (const s of siteRows ?? []) if (s.contract_id) siteCount.set(s.contract_id, (siteCount.get(s.contract_id) ?? 0) + 1);
  const edit = contracts.find((c) => c.id === editId) ?? null;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <div className="page-top">
        <span className="badge">ADMIN</span>
        <h1>Contracts</h1>
        <p>Each contract belongs to one provider. Sites point to a contract; the SLA is the monthly table in SPEC 3A.</p>
      </div>

      <section className="card">
        <h2 className="card-title">{edit ? `Edit ${edit.name}` : "Add a contract"}</h2>
        {edit && (
          <div className="card-sub">
            <Link href="/admin/contracts" className="link">
              Cancel editing, add a new one instead
            </Link>
          </div>
        )}
        <SaveForm key={edit?.id ?? "new"} action={saveContractAction} submitLabel={edit ? "Save changes" : "Add contract"}>
          <input type="hidden" name="id" value={edit?.id ?? ""} />
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Contract name" name="name" defaultValue={edit?.name} required />
            <label className="flex flex-col gap-1">
              <span className="field-label">
                Provider<span className="text-bad"> *</span>
              </span>
              <select name="provider_id" defaultValue={edit?.provider_id ?? ""} required className="input">
                <option value="" disabled>
                  Choose…
                </option>
                {(provs ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="field-label">Program</span>
              <select name="program" defaultValue={edit?.program ?? "other"} className="input">
                {PROGRAMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Start date" name="start_date" type="date" defaultValue={edit?.start_date} />
            <Field label="End date" name="end_date" type="date" defaultValue={edit?.end_date} />
          </div>
          <ActiveBox defaultChecked={edit?.active ?? true} />
        </SaveForm>
      </section>

      <section className="card">
        <h2 className="card-title">All contracts ({contracts.length})</h2>
        <div className="card-sub">Contracts past their end date are flagged so you can renew or deactivate them.</div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Contract</th>
                <th>Provider</th>
                <th>Program</th>
                <th>Start</th>
                <th>End</th>
                <th className="text-right">Active sites</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {contracts.map((c) => {
                const ended = c.end_date !== null && c.end_date < today;
                return (
                  <tr key={c.id} className={c.active ? "" : "opacity-60"}>
                    <td className="font-display font-semibold">{c.name}</td>
                    <td>{c.provider?.short_code ?? "—"}</td>
                    <td>{c.program}</td>
                    <td className="whitespace-nowrap">{c.start_date ?? "—"}</td>
                    <td className="whitespace-nowrap">
                      {c.end_date ?? "—"} {ended && c.active && <span className="pill p-warn">▲ ended</span>}
                    </td>
                    <td className="text-right">{siteCount.get(c.id) ?? 0}</td>
                    <td>{c.active ? <span className="pill p-ok">Active</span> : <span className="pill p-mut">Inactive</span>}</td>
                    <td>
                      <Link href={`/admin/contracts?edit=${c.id}`} className="link text-sm">
                        Edit
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
