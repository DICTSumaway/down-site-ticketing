import Link from "next/link";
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

  const cards = [
    { href: "/admin/users", title: "Users", value: users, sub: "Invite people, set roles, password links" },
    { href: "/admin/providers", title: "Providers", value: providers, sub: "ISPs and their NOC / manager / management emails" },
    { href: "/admin/contracts", title: "Contracts", value: contracts, sub: "Per provider and program, with dates" },
    { href: "/admin/sites", title: "Sites", value: sites, sub: "Site list, and import from CSV" },
    { href: "/admin/settings", title: "Settings", value: null, sub: "Escalation levels, reminders, bands, email mode" },
    { href: "/admin/email", title: "Email log", value: queued.count ?? 0, sub: "Queued or failed emails shown here" },
  ];

  return (
    <div className="space-y-5">
      <div className="page-top">
        <span className="badge">ADMIN</span>
        <h1>Administration</h1>
        <p>Only the DICT admin can see and change these. Counts show active records.</p>
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="tile" style={{ "--accent": "var(--color-navy)" } as React.CSSProperties}>
            <div className="tile-label">{c.title}</div>
            {c.value !== null && <div className="tile-value">{c.value.toLocaleString()}</div>}
            <div className="mt-1 text-sm text-muted">{c.sub}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
