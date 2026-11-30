import Link from "next/link";
import { DeleteSiteButton } from "./DeleteSiteButton";
import { REGION3_PROVINCES } from "@/lib/admin/site-import";
import { requireRole } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { isUuid } from "@/lib/tickets/queries";
import { saveSiteAction } from "../master-actions";
import { ActiveBox, Field, SaveForm } from "../SaveForm";

export const instant = false;
const PAGE = 100;

type S = {
  id: string;
  site_code: string;
  site_name: string;
  province: string;
  municipality: string;
  barangay: string | null;
  site_type: string | null;
  provider_id: string;
  contract_id: string | null;
  active: boolean;
  provider: { short_code: string } | null;
  contract: { name: string } | null;
};

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v || undefined;
}

export default async function SitesAdminPage({ searchParams }: PageProps<"/admin/sites">) {
  await requireRole(["dict_admin"]);
  const sp = await searchParams;
  const q = (one(sp.q) ?? "").replace(/[,()%*\\"']/g, " ").trim().slice(0, 60);
  const province = one(sp.province);
  const provider = one(sp.provider);
  const contract = one(sp.contract);
  const show = one(sp.show) ?? "active";
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);
  const editId = one(sp.edit);

  const supabase = await createSupabaseServer();
  let query = supabase
    .from("sites")
    .select("*, provider:providers ( short_code ), contract:contracts ( name )", { count: "exact" })
    .order("site_code")
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (q) query = query.or(`site_code.ilike.%${q}%,site_name.ilike.%${q}%,municipality.ilike.%${q}%`);
  if (province) query = query.eq("province", province);
  if (provider && isUuid(provider)) query = query.eq("provider_id", provider);
  if (contract && isUuid(contract)) query = query.eq("contract_id", contract);
  if (show === "active") query = query.eq("active", true);
  if (show === "inactive") query = query.eq("active", false);

  const [{ data, count, error }, { data: provs }, { data: cons }, editRes] = await Promise.all([
    query,
    supabase.from("providers").select("id, name, short_code").order("name"),
    supabase.from("contracts").select("id, name, provider:providers ( short_code )").order("name"),
    editId && isUuid(editId) ? supabase.from("sites").select("*").eq("id", editId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (error) throw new Error(error.message);
  const sites = (data ?? []) as S[];
  const edit = (editRes.data ?? null) as S | null;
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  const keep = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (province) p.set("province", province);
    if (provider) p.set("provider", provider);
    if (contract) p.set("contract", contract);
    if (show !== "active") p.set("show", show);
    for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
    return `/admin/sites?${p}`;
  };

  return (
    <div className="space-y-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <div className="page-top flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="badge">Admin</span>
          <h1>Sites</h1>
          <p>Free Wi-Fi sites (locations). The site code must be unique; tickets are opened per site.</p>
        </div>
        <Link href="/admin/sites/import" className="btn btn-primary">
          ⬆ Import from CSV
        </Link>
      </div>

      <section className="card">
        <h2 className="card-title">{edit ? `Edit ${edit.site_code}` : "Add one site"}</h2>
        {edit && (
          <div className="card-sub">
            <Link href="/admin/sites" className="link">
              Cancel editing, add a new one instead
            </Link>
          </div>
        )}
        <SaveForm key={edit?.id ?? "new"} action={saveSiteAction} submitLabel={edit ? "Save changes" : "Add site"}>
          <input type="hidden" name="id" value={edit?.id ?? ""} />
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Site code" name="site_code" defaultValue={edit?.site_code} required />
            <Field label="Site name" name="site_name" defaultValue={edit?.site_name} required />
            <Field label="Site type" name="site_type" defaultValue={edit?.site_type} placeholder="school, LGU, market, RHU…" />
            <label className="flex flex-col gap-1">
              <span className="field-label">
                Province<span className="text-bad"> *</span>
              </span>
              <select name="province" defaultValue={edit?.province ?? ""} required className="input">
                <option value="" disabled>
                  Choose…
                </option>
                {REGION3_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Municipality / city" name="municipality" defaultValue={edit?.municipality} required />
            <Field label="Barangay" name="barangay" defaultValue={edit?.barangay} />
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
            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="field-label">Contract (must belong to the same provider)</span>
              <select name="contract_id" defaultValue={edit?.contract_id ?? ""} className="input">
                <option value="">— None —</option>
                {((cons ?? []) as unknown as { id: string; name: string; provider: { short_code: string } | null }[]).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.provider?.short_code ?? "?"})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ActiveBox defaultChecked={edit?.active ?? true} />
        </SaveForm>
      </section>

      <form className="fbar">
        <label className="field grow-[2]">
          <span className="field-label">Search</span>
          <input name="q" defaultValue={q} placeholder="Code, name or municipality" className="input" />
        </label>
        <label className="field">
          <span className="field-label">Province</span>
          <select name="province" defaultValue={province ?? ""} className="input">
            <option value="">All</option>
            {REGION3_PROVINCES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Provider</span>
          <select name="provider" defaultValue={provider ?? ""} className="input">
            <option value="">All</option>
            {(provs ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.short_code}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Contract</span>
          <select name="contract" defaultValue={contract ?? ""} className="input">
            <option value="">All</option>
            {((cons ?? []) as unknown as { id: string; name: string; provider: { short_code: string } | null }[]).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.provider?.short_code ?? "?"})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Show</span>
          <select name="show" defaultValue={show} className="input">
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
        </label>
        <button className="btn btn-primary">Apply</button>
      </form>

      <section className="card">
        <h2 className="card-title">
          {total.toLocaleString()} site(s){pages > 1 && ` · page ${page} of ${pages}`}
        </h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Location</th>
                <th>Type</th>
                <th>Provider</th>
                <th>Contract</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id} className={s.active ? "" : "opacity-60"}>
                  <td className="font-mono text-xs">{s.site_code}</td>
                  <td className="font-display font-semibold">{s.site_name}</td>
                  <td className="text-xs">
                    {s.barangay ? `${s.barangay}, ` : ""}
                    {s.municipality}, {s.province}
                  </td>
                  <td className="text-xs">{s.site_type ?? "—"}</td>
                  <td>{s.provider?.short_code ?? "—"}</td>
                  <td className="text-xs">{s.contract?.name ?? "—"}</td>
                  <td>{s.active ? <span className="pill p-ok">Active</span> : <span className="pill p-mut">Inactive</span>}</td>
                  <td className="whitespace-nowrap">
                    <Link href={keep({ edit: s.id, page })} className="link text-sm">
                      Edit
                    </Link>
                    <span className="mx-1.5 text-line">|</span>
                    <DeleteSiteButton id={s.id} code={s.site_code} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="mt-3 flex gap-2">
            {page > 1 && (
              <Link href={keep({ page: page - 1 })} className="btn btn-outline">
                ← Previous
              </Link>
            )}
            {page < pages && (
              <Link href={keep({ page: page + 1 })} className="btn btn-outline">
                Next →
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
