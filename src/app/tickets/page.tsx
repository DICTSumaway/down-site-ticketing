import Link from "next/link";
import { Elapsed } from "@/components/Elapsed";
import { STATUS_ACCENT, StatusBadge } from "@/components/StatusBadge";
import { countByStatus, getApprovedExclusions, listProviders, listProvinces, listTickets } from "@/lib/tickets/queries";
import { requireUser } from "@/lib/auth";
import { ISSUE_CATEGORY_LABELS, STATUSES, STATUS_LABELS, canOpenTickets } from "@/lib/tickets/rules";
import { allowanceColor, computeDowntime } from "@/lib/tickets/downtime";
import { formatManila } from "@/lib/time";

// Always shows live database data, so this page waits for it instead of pre-rendering (Next.js 16).
export const instant = false;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v || undefined;
}

export default async function TicketsPage({ searchParams }: PageProps<"/tickets">) {
  const user = await requireUser();
  const isProvider = user.role === "provider";
  const sp = await searchParams;
  const filters = {
    status: one(sp.status) ?? "active",
    providerId: one(sp.provider),
    province: one(sp.province),
    q: one(sp.q),
    level: one(sp.level),
    breached: one(sp.breached),
  };

  const [tickets, providers, provinces, counts] = await Promise.all([
    listTickets(filters),
    listProviders(),
    listProvinces(),
    countByStatus(),
  ]);
  const serverNow = new Date().toISOString();
  const exclusionsByTicket = await getApprovedExclusions(tickets.map((t) => t.id));
  const activeCount = counts.OPEN + counts.ACKNOWLEDGED + counts.IN_PROGRESS + counts.PENDING_VERIFICATION;

  /** Link for a status tile: keeps the other filters, swaps the status. */
  const statusHref = (status: string) => {
    const p = new URLSearchParams();
    p.set("status", status);
    if (filters.providerId) p.set("provider", filters.providerId);
    if (filters.province) p.set("province", filters.province);
    if (filters.q) p.set("q", filters.q);
    if (filters.level) p.set("level", filters.level);
    if (filters.breached) p.set("breached", filters.breached);
    return `/tickets?${p.toString()}`;
  };

  const tiles = [
    { key: "active", label: "Active", value: activeCount, accent: "var(--color-navy)" },
    ...STATUSES.map((s) => ({ key: s, label: STATUS_LABELS[s], value: counts[s], accent: STATUS_ACCENT[s] })),
  ];

  return (
    <div className="space-y-5">
      <div className="page-top flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="badge">FPIAP · DICT Region 3</span>
          <h1>Down-site tickets</h1>
          <p>
            {isProvider
              ? `Outages at ${user.providerName ?? "your company"}'s sites, from report to verified restoration.`
              : "Free Wi-Fi site outages from report to verified restoration."}
          </p>
        </div>
        {canOpenTickets(user.role) && (
          <Link href="/tickets/new" className="btn btn-primary">
            + New ticket
          </Link>
        )}
      </div>
      {sp.welcome === "1" && (
        <p className="m-0 rounded-lg border-l-4 border-ok bg-ok/10 px-4 py-2.5 text-sm">
          Password saved. Welcome, <b>{user.fullName}</b>.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((t) => (
          <Link
            key={t.key}
            href={statusHref(t.key)}
            className={`tile ${filters.status === t.key ? "is-on" : ""}`}
            style={{ "--accent": t.accent } as React.CSSProperties}
          >
            <div className="tile-label">{t.label}</div>
            <div className="tile-value">{t.value}</div>
          </Link>
        ))}
      </div>

      {/* Plain GET form: filters go into the URL, so a filtered list can be bookmarked or shared. */}
      <form className="fbar">
        <label className="field">
          <span className="field-label">Status</span>
          <select name="status" defaultValue={filters.status} className="input">
            <option value="active">Active (not closed/cancelled)</option>
            <option value="all">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        {!isProvider && (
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
          <span className="field-label">Level</span>
          <select name="level" defaultValue={filters.level ?? ""} className="input">
            <option value="">All levels</option>
            <option value="1">L1</option>
            <option value="2">L2</option>
            <option value="3">L3</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">SLA</span>
          <select name="breached" defaultValue={filters.breached ?? ""} className="input">
            <option value="">All</option>
            <option value="1">Breached only</option>
          </select>
        </label>
        <label className="field grow-[2]">
          <span className="field-label">Search</span>
          <input name="q" defaultValue={filters.q ?? ""} placeholder="Ticket no, site code or name" className="input" />
        </label>
        <div className="flex gap-2">
          <button className="btn btn-primary">Apply</button>
          <Link href="/tickets" className="btn btn-outline">
            Reset
          </Link>
        </div>
      </form>

      <section className="card">
        <h2 className="card-title">
          {filters.status === "active"
            ? "Active tickets"
            : filters.status === "all"
              ? "All tickets"
              : `${STATUS_LABELS[filters.status as keyof typeof STATUS_LABELS] ?? "Tickets"} tickets`}
        </h2>
        <div className="card-sub">
          {tickets.length} ticket(s). Net downtime (after approved exclusions) vs. the 36 h monthly allowance: green = under 27 h, amber = 27–36 h, red = over 36 h.
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Site</th>
                <th>Province</th>
                <th>Provider</th>
                <th>Issue</th>
                <th>Status</th>
                <th>Down since</th>
                <th>Net downtime</th>
              </tr>
            </thead>
            <tbody>
              {tickets.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted">
                    No tickets match these filters.
                  </td>
                </tr>
              )}
              {tickets.map((t) => {
                // Clock stops at the APPROVED restored_at (older Phase 1-2 tickets: at closed_at).
                const stoppedAt = t.restored_at ?? (t.status === "CLOSED" ? t.closed_at : null);
                const dt = computeDowntime({
                  downSince: t.down_since,
                  closures: stoppedAt ? [{ restored_at: stoppedAt, status: "approved" }] : [],
                  exclusions: exclusionsByTicket.get(t.id) ?? [],
                  now: serverNow,
                });
                const dot = { green: "bg-ok", amber: "bg-[#f2b705]", red: "bg-bad" }[allowanceColor(dt.netMinutes)];
                return (
                  <tr key={t.id}>
                    <td className="whitespace-nowrap">
                      <Link href={`/tickets/${t.id}`} className="link font-mono text-[13px]">
                        {t.ticket_no}
                      </Link>
                    </td>
                    <td>
                      <div className="font-display font-semibold">{t.site.site_name}</div>
                      <div className="font-mono text-xs text-muted">{t.site.site_code}</div>
                    </td>
                    <td>{t.site.province}</td>
                    <td title={t.provider.name}>{t.provider.short_code}</td>
                    <td>{ISSUE_CATEGORY_LABELS[t.issue_category]}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge status={t.status} />
                        <span className={`pill ${t.current_level >= 3 ? "p-bad" : t.current_level === 2 ? "p-warn" : "p-mut"}`}>L{t.current_level}</span>
                        {t.sla_breached && <span className="pill p-bad" title="Site over the 36 h monthly allowance">▲ Breached</span>}
                      </div>
                    </td>
                    <td className="whitespace-nowrap">{formatManila(t.down_since)}</td>
                    <td className="whitespace-nowrap">
                      {t.status === "CANCELLED" ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
                          <Elapsed from={t.down_since} until={stoppedAt} serverNow={serverNow} minus={dt.excludedMinutes} />
                        </span>
                      )}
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
