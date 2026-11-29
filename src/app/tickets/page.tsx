import Link from "next/link";
import { Elapsed } from "@/components/Elapsed";
import { StatusBadge } from "@/components/StatusBadge";
import { listProviders, listProvinces, listTickets } from "@/lib/tickets/queries";
import { ISSUE_CATEGORY_LABELS, STATUSES, STATUS_LABELS } from "@/lib/tickets/rules";
import { SLA_DOT, slaColor } from "@/lib/tickets/sla";
import { formatManila } from "@/lib/time";

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v || undefined;
}

export default async function TicketsPage({ searchParams }: PageProps<"/tickets">) {
  const sp = await searchParams;
  const filters = {
    status: one(sp.status) ?? "active",
    providerId: one(sp.provider),
    province: one(sp.province),
    q: one(sp.q),
  };

  const [tickets, providers, provinces] = await Promise.all([
    listTickets(filters),
    listProviders(),
    listProvinces(),
  ]);
  const serverNow = new Date().toISOString();

  const select = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Tickets</h1>
        <Link
          href="/tickets/new"
          className="rounded-md bg-blue-700 px-3 py-2 text-sm font-medium text-white hover:bg-blue-800"
        >
          + New ticket
        </Link>
      </div>

      {/* Plain GET form: filters go into the URL, so a filtered list can be bookmarked or shared. */}
      <form className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Status
          <select name="status" defaultValue={filters.status} className={select}>
            <option value="active">Active (not closed/cancelled)</option>
            <option value="all">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Provider
          <select name="provider" defaultValue={filters.providerId ?? ""} className={select}>
            <option value="">All</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Province
          <select name="province" defaultValue={filters.province ?? ""} className={select}>
            <option value="">All</option>
            {provinces.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Search
          <input
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Ticket no, site code or name"
            className={`${select} w-64`}
          />
        </label>
        <button className="rounded-md border border-slate-300 bg-slate-100 px-3 py-1.5 text-sm hover:bg-slate-200">
          Apply
        </button>
        <Link href="/tickets" className="py-1.5 text-sm text-slate-600 underline">
          Reset
        </Link>
      </form>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Ticket</th>
              <th className="px-3 py-2">Site</th>
              <th className="px-3 py-2">Province</th>
              <th className="px-3 py-2">Provider</th>
              <th className="px-3 py-2">Issue</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Down since</th>
              <th className="px-3 py-2">Elapsed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tickets.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                  No tickets match these filters.
                </td>
              </tr>
            )}
            {tickets.map((t) => {
              const end = t.closed_at ?? serverNow;
              const color = t.status === "CANCELLED" ? "none" : slaColor(t.down_since, end, t.contract?.restoration_sla_hours);
              return (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono text-xs">
                    <Link href={`/tickets/${t.id}`} className="text-blue-700 hover:underline">
                      {t.ticket_no}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium">{t.site.site_name}</div>
                    <div className="font-mono text-xs text-slate-500">{t.site.site_code}</div>
                  </td>
                  <td className="px-3 py-2">{t.site.province}</td>
                  <td className="px-3 py-2">{t.provider.short_code}</td>
                  <td className="px-3 py-2">{ISSUE_CATEGORY_LABELS[t.issue_category]}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{formatManila(t.down_since)}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {t.status === "CANCELLED" ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full ${SLA_DOT[color]}`} title={`SLA: ${color}`} />
                        <Elapsed from={t.down_since} until={t.closed_at} serverNow={serverNow} />
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        {tickets.length} ticket(s). Dot colour vs. contract SLA: green = OK, amber = 75% used, red = exceeded.
      </p>
    </div>
  );
}
