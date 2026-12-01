import Link from "next/link";
import { StatusBadge } from "@/components/StatusBadge";
import { requireUser } from "@/lib/auth";
import { onlineSummary, type OnlineRow, type SiteForStatus } from "@/lib/dashboard/online";
import { loadMonthlyReport, type SiteRow } from "@/lib/reports/load";
import { currentManilaMonth, monthLabel } from "@/lib/reports/monthly";
import { createSupabaseServer } from "@/lib/supabase/server";
import { MONTHLY_ALLOWANCE_MINUTES } from "@/lib/tickets/downtime";
import { getIncidentReportLinks, listTickets } from "@/lib/tickets/queries";
import type { Ticket } from "@/lib/tickets/types";
import { formatDuration, formatManila, minutesBetween } from "@/lib/time";

export const instant = false;

type Count = { label: string; count: number };

function countBy(tickets: Ticket[], keyOf: (t: Ticket) => string): Count[] {
  const m = new Map<string, number>();
  for (const t of tickets) m.set(keyOf(t), (m.get(keyOf(t)) ?? 0) + 1);
  return [...m.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** One-series horizontal bars: a single hue, value written beside each bar (no colour-only meaning). */
function Bars({ data, empty }: { data: Count[]; empty: string }) {
  if (data.length === 0) return <p className="m-0 text-sm text-muted">{empty}</p>;
  const max = Math.max(...data.map((d) => d.count));
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {data.map((d) => (
        <li key={d.label} className="grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-3 text-sm" title={`${d.label}: ${d.count}`}>
          <span className="truncate">{d.label}</span>
          <span className="h-3 rounded-r-[4px] bg-soft">
            <span className="block h-3 rounded-r-[4px] bg-navy" style={{ width: `${(d.count / max) * 100}%` }} />
          </span>
          <b className="text-right tabular-nums">{d.count}</b>
        </li>
      ))}
    </ul>
  );
}

const fmtPct = (n: number) => `${n.toFixed(1)}%`;

/** All active sites the signed-in user may see (RLS), with province and contract. */
async function loadActiveSites(supabase: Awaited<ReturnType<typeof createSupabaseServer>>): Promise<SiteForStatus[]> {
  const out: SiteForStatus[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("sites")
      .select("id, province, contract:contracts ( name )")
      .eq("active", true)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as unknown as { id: string; province: string | null; contract: { name: string } | null }[]) {
      out.push({ id: r.id, province: r.province, contract: r.contract?.name ?? null });
    }
    if (!data || data.length < 1000) return out;
  }
}

/** Online % with a small bar (green ≥ 95%, amber ≥ 90%, red below), value always written. */
function PctBar({ value }: { value: number }) {
  const colour = value >= 95 ? "var(--color-ok)" : value >= 90 ? "#f2b705" : "var(--color-bad)";
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="hidden h-2 w-20 rounded-full bg-soft sm:block">
        <span className="block h-2 rounded-full" style={{ width: `${value}%`, background: colour }} />
      </span>
      <b className="w-14 text-right tabular-nums">{fmtPct(value)}</b>
    </span>
  );
}

function OnlineTable({ title, rows }: { title: string; rows: OnlineRow[] }) {
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      <div className="card-sub">Lowest online % first.</div>
      <div className="tbl-wrap max-h-[420px]">
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th className="text-right">Sites</th>
              <th className="text-right">Online</th>
              <th className="text-right">Offline</th>
              <th className="text-right">Online %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="font-semibold">{r.label}</td>
                <td className="text-right tabular-nums">{r.sites}</td>
                <td className="text-right tabular-nums">{r.online}</td>
                <td className={`text-right tabular-nums ${r.offline > 0 ? "font-bold text-bad" : ""}`}>{r.offline}</td>
                <td>
                  <PctBar value={r.onlinePct} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function allowanceStatus(r: SiteRow): { pill: string; text: string } {
  if (r.netMinutes > MONTHLY_ALLOWANCE_MINUTES) return { pill: "p-bad", text: `▲ Over · ${r.band.credit_percent}% credit` };
  return { pill: "p-warn", text: "● Near the 36 h allowance" };
}

export default async function DashboardPage() {
  const user = await requireUser();
  const supabase = await createSupabaseServer();
  const month = currentManilaMonth();
  const now = new Date();

  const [active, report, pendingRes, sites] = await Promise.all([
    listTickets({ status: "active" }),
    loadMonthlyReport(supabase, month),
    supabase.from("closure_requests").select("ticket_id, submitted_at").eq("status", "pending"),
    loadActiveSites(supabase),
  ]);
  // offline = the site has an unfinished ticket
  const online = onlineSummary(sites, active.map((t) => t.site.id));
  const submittedAt = new Map((pendingRes.data ?? []).map((p) => [p.ticket_id as string, p.submitted_at as string]));

  const pdfLinks = await getIncidentReportLinks(active.map((t) => t.id));
  const pdfLink = (id: string) => {
    const url = pdfLinks.get(id);
    return url ? (
      <a href={url} target="_blank" rel="noreferrer" className="link text-[13px]">
        PDF
      </a>
    ) : (
      <span className="pill p-bad">no PDF</span>
    );
  };

  const openUnack = active.filter((t) => t.status === "OPEN");
  const pending = active.filter((t) => t.status === "PENDING_VERIFICATION");
  const watch = report.rows.filter((r) => r.netMinutes >= 0.75 * MONTHLY_ALLOWANCE_MINUTES);
  const over = watch.filter((r) => r.netMinutes > MONTHLY_ALLOWANCE_MINUTES);

  const tiles = [
    { label: "Active tickets", value: active.length, accent: "var(--color-navy)", href: "/tickets" },
    { label: "Open, not acknowledged", value: openUnack.length, accent: "var(--color-bad)", href: "/tickets?status=OPEN" },
    { label: "Pending DICT verification", value: pending.length, accent: "var(--color-violet)", href: "/tickets?status=PENDING_VERIFICATION" },
    { label: "Sites over allowance", value: over.length, accent: "var(--color-bad)", href: "/reports" },
    { label: "Sites near allowance", value: watch.length - over.length, accent: "#f2b705", href: "/reports" },
  ];

  return (
    <div className="space-y-5">
      <div className="page-top">
        <span className="badge">FPIAP · DICT Region 3</span>
        <h1>Dashboard</h1>
        <p>
          Live status of Free Wi-Fi outages{user.role === "provider" ? ` for ${user.providerName ?? "your company"}` : ""}.
          Monthly figures are for {monthLabel(month)} so far.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-5">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="tile" style={{ "--accent": t.accent } as React.CSSProperties}>
            <div className="tile-label">{t.label}</div>
            <div className="tile-value">{t.value}</div>
          </Link>
        ))}
      </div>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="card-title m-0">Sites online now</h2>
            <div className="card-sub m-0">
              A site is offline while it has an unfinished ticket (open, acknowledged, in progress or pending verification).
            </div>
          </div>
          <span className="text-sm text-muted">as of {formatManila(now.toISOString())}</span>
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="tile" style={{ "--accent": "var(--color-ok)" } as React.CSSProperties}>
            <div className="tile-label">Online sites</div>
            <div className="tile-value">
              {online.total.online.toLocaleString()} <span className="text-[16px] text-ok">{fmtPct(online.total.onlinePct)}</span>
            </div>
          </div>
          <Link href="/tickets" className="tile" style={{ "--accent": "var(--color-bad)" } as React.CSSProperties}>
            <div className="tile-label">Offline sites (with a ticket)</div>
            <div className="tile-value">
              {online.total.offline.toLocaleString()}{" "}
              <span className="text-[16px] text-bad">{fmtPct(100 - online.total.onlinePct)}</span>
            </div>
          </Link>
          <div className="tile" style={{ "--accent": "var(--color-navy)" } as React.CSSProperties}>
            <div className="tile-label">Active sites monitored</div>
            <div className="tile-value">{online.total.sites.toLocaleString()}</div>
          </div>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-[#fbe3e1]" title={`${fmtPct(online.total.onlinePct)} online`}>
          <div className="h-3 rounded-full bg-ok" style={{ width: `${online.total.onlinePct}%` }} />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <OnlineTable title="Online % per province" rows={online.byProvince} />
        <OnlineTable title="Online % per contract" rows={online.byContract} />
      </div>

      {user.role !== "provider" && (
        <a
          href="https://nms-v2-web-rgkvi7273a-as.a.run.app/ops/region/III"
          target="_blank"
          rel="noreferrer"
          className="card flex flex-wrap items-center justify-between gap-2 no-underline hover:border-navy"
        >
          <span>
            <b className="font-display text-ink">NMS live status · Region III</b>
            <span className="block text-sm text-muted">Access points online / offline per project, from the DICT NMS.</span>
          </span>
          <span className="btn btn-outline">Open NMS ↗</span>
        </a>
      )}

      {user.role !== "provider" && (
        <a
          href="https://sites.google.com/dict.gov.ph/dictregion3fpiap/monitor"
          target="_blank"
          rel="noreferrer"
          className="card flex flex-wrap items-center justify-between gap-2 no-underline hover:border-navy"
        >
          <span>
            <b className="font-display text-ink">Free Wi-Fi R3 Monitor</b>
            <span className="block text-sm text-muted">FPIAP monitoring page on the DICT Region 3 Google Site (sign in with your dict.gov.ph account).</span>
          </span>
          <span className="btn btn-outline">Open Monitor ↗</span>
        </a>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="card-title">Pending DICT verification</h2>
          <div className="card-sub">Closure requests waiting for review, longest wait first. (Reminders arrive in Phase 5.)</div>
          {pending.length === 0 ? (
            <p className="m-0 text-sm text-muted">Nothing waiting.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {pending
                .map((t) => ({ t, since: submittedAt.get(t.id) ?? t.opened_at }))
                .sort((a, b) => a.since.localeCompare(b.since))
                .map(({ t, since }) => {
                  const waited = minutesBetween(since, now);
                  return (
                    <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-l-4 border-line border-l-violet bg-white px-3 py-2">
                      <span>
                        <Link href={`/tickets/${t.id}`} className="link font-mono text-[13px]">
                          {t.ticket_no}
                        </Link>{" "}
                        <span className="text-sm">{t.site.site_name}</span> {pdfLink(t.id)}
                      </span>
                      <span className={`pill ${waited > 24 * 60 ? "p-bad" : "p-mut"}`}>
                        {waited > 24 * 60 ? "▲ " : ""}waiting {formatDuration(waited)}
                      </span>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Sites near or over the monthly allowance</h2>
          <div className="card-sub">
            Net downtime this month ≥ 27 h (75% of the 36 h allowance). Over 36 h means a service credit.
          </div>
          {watch.length === 0 ? (
            <p className="m-0 text-sm text-muted">No site is near the allowance this month.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {watch.map((r) => {
                const s = allowanceStatus(r);
                return (
                  <li key={r.site_id} className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-line bg-white px-3 py-2 text-sm">
                    <span>
                      <b className="font-display">{r.site_code}</b> {r.site_name} · {r.provider_code}
                    </span>
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums">{formatDuration(r.netMinutes)}</b>
                      <span className={`pill ${s.pill}`}>{s.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Active tickets by province</h2>
          <div className="card-sub">Open, acknowledged, in progress or pending verification.</div>
          <Bars data={countBy(active, (t) => t.site.province)} empty="No active tickets." />
        </section>

        {user.role !== "provider" && (
          <section className="card">
            <h2 className="card-title">Active tickets by provider</h2>
            <div className="card-sub">Same tickets, grouped by provider.</div>
            <Bars data={countBy(active, (t) => t.provider.name)} empty="No active tickets." />
          </section>
        )}

        <section className="card lg:col-span-2">
          <h2 className="card-title">Open and not yet acknowledged</h2>
          <div className="card-sub">Oldest first. SPEC sends a reminder after 2 h without acknowledgement (Phase 5).</div>
          {openUnack.length === 0 ? (
            <p className="m-0 text-sm text-muted">Every open ticket has been acknowledged.</p>
          ) : (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Site</th>
                    <th>Provider</th>
                    <th>Opened</th>
                    <th>Waiting</th>
                    <th>Status</th>
                    <th>Report</th>
                  </tr>
                </thead>
                <tbody>
                  {[...openUnack]
                    .sort((a, b) => a.opened_at.localeCompare(b.opened_at))
                    .map((t) => {
                      const waited = minutesBetween(t.opened_at, now);
                      return (
                        <tr key={t.id}>
                          <td>
                            <Link href={`/tickets/${t.id}`} className="link font-mono text-[13px]">
                              {t.ticket_no}
                            </Link>
                          </td>
                          <td>{t.site.site_name}</td>
                          <td>{t.provider.short_code}</td>
                          <td className="whitespace-nowrap">{formatManila(t.opened_at)}</td>
                          <td>
                            <span className={`pill ${waited > 120 ? "p-bad" : "p-mut"}`}>
                              {waited > 120 ? "▲ " : ""}
                              {formatDuration(waited)}
                            </span>
                          </td>
                          <td>
                            <StatusBadge status={t.status} />
                          </td>
                          <td>{pdfLink(t.id)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
