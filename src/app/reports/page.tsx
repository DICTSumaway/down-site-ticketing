import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { loadMonthlyReport, type GroupRow, type SiteRow } from "@/lib/reports/load";
import { currentManilaMonth, monthKey, monthLabel, parseMonth } from "@/lib/reports/monthly";
import { defaultPeriod } from "@/lib/reports/service-report";
import { createSupabaseServer } from "@/lib/supabase/server";
import { listProviders } from "@/lib/tickets/queries";
import { formatDuration } from "@/lib/time";

export const instant = false;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v || undefined;
}

const fmtPct = (n: number) => `${n.toFixed(2)}%`;

function creditPill(r: SiteRow) {
  const c = r.band.credit_percent;
  if (r.netMinutes === 0) return <span className="pill p-mut">No downtime</span>;
  if (c === 0) return <span className="pill p-ok">✓ 0% · within allowance</span>;
  return <span className={`pill ${c >= 60 ? "p-bad" : "p-warn"}`}>▲ {c}% credit · {r.band.extension_days} days</span>;
}

function GroupTable({ title, sub, rows }: { title: string; sub: string; rows: GroupRow[] }) {
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      <div className="card-sub">{sub}</div>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th className="text-right">Sites</th>
              <th className="text-right">With downtime</th>
              <th className="text-right">Net downtime</th>
              <th className="text-right">With service credit</th>
              <th className="text-right">SLA compliance</th>
              <th className="text-right">Avg availability</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.key}>
                <td className="font-display font-semibold">{g.label}</td>
                <td className="text-right">{g.sites}</td>
                <td className="text-right">{g.sitesWithDowntime}</td>
                <td className="text-right whitespace-nowrap">
                  {formatDuration(g.netMinutes)} <span className="text-xs text-muted">({g.netMinutes.toLocaleString()} min)</span>
                </td>
                <td className="text-right">{g.sitesWithCredit}</td>
                <td className="text-right">{fmtPct(g.compliancePercent)}</td>
                <td className="text-right">{fmtPct(g.avgAvailabilityPercent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requireUser();
  const sp = await searchParams;
  const month = parseMonth(one(sp.month)) ?? currentManilaMonth();
  const filters = { providerId: one(sp.provider), province: one(sp.province), contract: one(sp.contract) };
  const showAll = one(sp.show) === "all";

  const supabase = await createSupabaseServer();
  const [report, providers] = await Promise.all([loadMonthlyReport(supabase, month, filters), listProviders()]);
  const allRows = report.rows;
  const rows = showAll ? allRows : allRows.filter((r) => r.netMinutes > 0);
  const breached = allRows.filter((r) => r.band.credit_percent > 0);
  const provinces = [...new Set(allRows.map((r) => r.province))].sort();
  const contracts = [...new Set(allRows.map((r) => r.contract_name))].sort();
  const t = report.totals;
  // Word report period: the selected month (up to today for the current month).
  const today = defaultPeriod();
  const monthFirst = `${monthKey(month)}-01`;
  const monthLast = `${monthKey(month)}-${String(new Date(Date.UTC(month.year, month.month, 0)).getUTCDate()).padStart(2, "0")}`;
  const period = { from: monthFirst, to: monthLast < today.to ? monthLast : today.to < monthFirst ? monthLast : today.to };

  const qs = new URLSearchParams();
  qs.set("month", monthKey(month));
  if (filters.providerId) qs.set("provider", filters.providerId);
  if (filters.province) qs.set("province", filters.province);
  if (filters.contract) qs.set("contract", filters.contract);

  const tiles = [
    { label: "Sites", value: String(t.sites), accent: "var(--color-navy)" },
    { label: "Sites with downtime", value: String(t.sitesWithDowntime), accent: "var(--color-info)" },
    { label: "Net downtime", value: formatDuration(t.netMinutes), accent: "var(--color-violet)" },
    { label: "Sites with service credit", value: String(t.sitesWithCredit), accent: "var(--color-bad)" },
    { label: "SLA compliance", value: fmtPct(t.compliancePercent), accent: "var(--color-ok)" },
  ];

  return (
    <div className="space-y-5">
      <div className="page-top flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="badge">FPIAP · DICT Region 3</span>
          <h1>Monthly downtime report</h1>
          <p>
            {monthLabel(month)} · per site, Manila time. Net downtime = outage minutes in the month minus approved
            exclusions; the service credit band follows SPEC Section 3A.
            {user.role === "provider" && " Showing your company's sites only."}
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`/reports/export?${qs}&format=xlsx`} className="btn btn-primary">
            ⬇ Excel
          </a>
          <a href={`/reports/export?${qs}&format=csv`} className="btn btn-outline">
            ⬇ CSV
          </a>
        </div>
      </div>

      <form className="fbar">
        <label className="field">
          <span className="field-label">Month</span>
          <input type="month" name="month" defaultValue={monthKey(month)} className="input" />
        </label>
        {user.role !== "provider" && (
          <label className="field">
            <span className="field-label">Provider</span>
            <select name="provider" defaultValue={filters.providerId ?? ""} className="input">
              <option value="">All providers</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="field-label">Province</span>
          <select name="province" defaultValue={filters.province ?? ""} className="input">
            <option value="">All provinces</option>
            {provinces.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Contract</span>
          <select name="contract" defaultValue={filters.contract ?? ""} className="input">
            <option value="">All contracts</option>
            {contracts.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Sites shown</span>
          <select name="show" defaultValue={showAll ? "all" : ""} className="input">
            <option value="">Only sites with downtime</option>
            <option value="all">All sites</option>
          </select>
        </label>
        <div className="flex gap-2">
          <button className="btn btn-primary">Apply</button>
          <Link href="/reports" className="btn btn-outline">
            Reset
          </Link>
        </div>
      </form>

      <section className="card">
        <h2 className="card-title">Monthly Service &amp; Downtime Report (Word)</h2>
        <div className="card-sub">
          The DICT template: for each site in the contract, a Service Report page and a Downtime Report page. Pick any
          date range; the numbers follow the same downtime rules as this page.
        </div>
        <form action="/reports/service-report" method="get" className="flex flex-wrap items-end gap-3">
          <label className="field">
            <span className="field-label">Contract</span>
            <select name="contract" defaultValue={filters.contract ?? ""} className="input" required>
              <option value="" disabled>
                Choose a contract
              </option>
              {contracts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">From</span>
            <input type="date" name="from" defaultValue={period.from} className="input" required />
          </label>
          <label className="field">
            <span className="field-label">To</span>
            <input type="date" name="to" defaultValue={period.to} className="input" required />
          </label>
          <button className="btn btn-primary">⬇ Download Word</button>
        </form>
      </section>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-5">
        {tiles.map((x) => (
          <div key={x.label} className="tile" style={{ "--accent": x.accent } as React.CSSProperties}>
            <div className="tile-label">{x.label}</div>
            <div className="tile-value">{x.value}</div>
          </div>
        ))}
      </div>

      <section className="card">
        <h2 className="card-title">Per site ({rows.length})</h2>
        <div className="card-sub">
          Sorted by net downtime. Minutes decide the band (2,160 min = 0%, 2,161 min = 20%). Availability % is for
          display only.
        </div>
        <div className="tbl-wrap max-h-[560px]">
          <table className="tbl">
            <thead>
              <tr>
                <th>Site</th>
                <th>Province</th>
                <th>Provider</th>
                <th>Contract</th>
                <th className="text-right">Tickets</th>
                <th className="text-right">Downtime</th>
                <th className="text-right">Excluded</th>
                <th className="text-right">Net (min)</th>
                <th className="text-right">Availability</th>
                <th>Service credit</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-muted">
                    No downtime recorded for this month and filter.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.site_id}>
                  <td>
                    <div className="font-display font-semibold">{r.site_name}</div>
                    <div className="font-mono text-xs text-muted">{r.site_code}</div>
                  </td>
                  <td>{r.province}</td>
                  <td title={r.provider_name}>{r.provider_code}</td>
                  <td className="text-xs">{r.contract_name}</td>
                  <td className="text-right">{r.tickets}</td>
                  <td className="text-right whitespace-nowrap">{formatDuration(r.grossMinutes)}</td>
                  <td className="text-right whitespace-nowrap">{r.excludedMinutes ? formatDuration(r.excludedMinutes) : "—"}</td>
                  <td className="text-right font-semibold">{r.netMinutes.toLocaleString()}</td>
                  <td className="text-right">{fmtPct(r.availabilityPercent)}</td>
                  <td>{creditPill(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {breached.length > 0 && (
        <section className="card">
          <h2 className="card-title">Sites with service credit ({breached.length})</h2>
          <div className="card-sub">Net downtime over 2,160 minutes this month.</div>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {breached.map((r) => (
              <li key={r.site_id} className="rounded-[9px] border border-l-4 border-line border-l-bad bg-white px-3 py-2 text-sm">
                <b className="font-display">{r.site_code}</b> {r.site_name} · {formatDuration(r.netMinutes)} ·{" "}
                <b>{r.band.credit_percent}%</b> / {r.band.extension_days} days
              </li>
            ))}
          </ul>
        </section>
      )}

      {user.role !== "provider" && (
        <GroupTable title="By provider" sub="SLA compliance = % of sites with no service credit this month." rows={report.byProvider} />
      )}
      <GroupTable title="By contract" sub="Same figures grouped by contract." rows={report.byContract} />
      <GroupTable title="By province" sub="Same figures grouped by province." rows={report.byProvince} />

      <section className="card">
        <h2 className="card-title">Service credit bands</h2>
        <div className="card-sub">Per site, per month (SPEC Section 3A). Editable by the admin in a later phase.</div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="text-right">Downtime from (min)</th>
                <th className="text-right">Downtime to (min)</th>
                <th>Monthly availability</th>
                <th className="text-right">Service credit</th>
                <th className="text-right">Extension days</th>
              </tr>
            </thead>
            <tbody>
              {report.bands.map((b) => (
                <tr key={b.downtime_from_min}>
                  <td className="text-right">{b.downtime_from_min.toLocaleString()}</td>
                  <td className="text-right">{b.downtime_to_min === null ? "and above" : b.downtime_to_min.toLocaleString()}</td>
                  <td>{b.availability_label}</td>
                  <td className="text-right">{b.credit_percent}%</td>
                  <td className="text-right">{b.extension_days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
