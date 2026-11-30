import Link from "next/link";
import { ADMIN_SECTIONS, AdminIcon } from "@/components/AdminIcon";
import { requireRole } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminHome() {
  await requireRole(["dict_admin"]);
  const supabase = await createSupabaseServer();
  const count = async (table: string, active = true) => {
    let q = supabase.from(table).select("id", { count: "exact", head: true });
    if (active) q = q.eq("active", true);
    return (await q).count ?? 0;
  };
  const [users, providers, contracts, sites, queued] = await Promise.all([
    count("profiles"),
    count("providers"),
    count("contracts"),
    count("sites"),
    supabase.from("email_log").select("id", { count: "exact", head: true }).in("status", ["queued", "failed"]),
  ]);

  const values: Record<string, { value: number; unit: string } | null> = {
    "/admin/users": { value: users, unit: "active users" },
    "/admin/providers": { value: providers, unit: "active providers" },
    "/admin/contracts": { value: contracts, unit: "active contracts" },
    "/admin/sites": { value: sites, unit: "active sites" },
    "/admin/settings": null,
    "/admin/email": { value: queued.count ?? 0, unit: "queued or failed" },
  };
  const cards = ADMIN_SECTIONS.map((a) => ({ ...a, count: values[a.href] ?? null }));

  return (
    <div className="space-y-5">
      <div className="page-top">
        <span className="badge">ADMIN</span>
        <h1>Administration</h1>
        <p>Only the DICT admin can see and change these. Pick a section below, or use the Admin menu at the top from any page.</p>
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="tile flex gap-3.5">
            <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[11px] bg-navy/10 text-navy">
              <AdminIcon name={c.icon} className="h-6 w-6" />
            </span>
            <span className="min-w-0">
              <b className="block font-display text-[16px] font-semibold text-navy">{c.title}</b>
              <span className="block text-sm text-muted">{c.sub}</span>
              {c.count && (
                <span className="mt-1.5 block text-[13px]">
                  <b className="font-display text-[18px] tabular-nums">{c.count.value.toLocaleString()}</b>{" "}
                  <span className="text-muted">{c.count.unit}</span>
                </span>
              )}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
