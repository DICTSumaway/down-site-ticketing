/**
 * Loads one month's data for the signed-in user (Row-Level Security applies: a provider only gets
 * its own company) and computes the per-site report with the rules in ./monthly.ts.
 * Takes a Supabase client so the page, the exports and the live test all use the same code.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeSiteMonths,
  DEFAULT_BANDS,
  emptySiteMonth,
  monthRange,
  type Band,
  type Month,
  type ReportExclusion,
  type ReportTicket,
  type SiteMonth,
} from "./monthly";

export type SiteRow = SiteMonth & {
  site_code: string;
  site_name: string;
  province: string;
  municipality: string;
  provider_id: string;
  provider_name: string;
  provider_code: string;
  contract_name: string;
  program: string;
};

export type GroupRow = {
  key: string;
  label: string;
  sites: number;
  sitesWithDowntime: number;
  tickets: number;
  netMinutes: number;
  sitesWithCredit: number;
  /** % of sites with no service credit this month */
  compliancePercent: number;
  avgAvailabilityPercent: number;
};

export type ReportFilters = { providerId?: string; province?: string; contract?: string };

export type MonthlyReport = {
  month: Month;
  bands: Band[];
  rows: SiteRow[];
  byProvider: GroupRow[];
  byContract: GroupRow[];
  byProvince: GroupRow[];
  totals: GroupRow;
};

type SiteRec = {
  id: string;
  site_code: string;
  site_name: string;
  province: string;
  municipality: string;
  provider_id: string;
  provider: { name: string; short_code: string } | null;
  contract: { name: string; program: string } | null;
};

export async function loadBands(supabase: SupabaseClient): Promise<Band[]> {
  const { data, error } = await supabase
    .from("service_credit_bands")
    .select("downtime_from_min, downtime_to_min, availability_label, credit_percent, extension_days")
    .order("downtime_from_min");
  if (error || !data || data.length === 0) return DEFAULT_BANDS;
  return data.map((b) => ({ ...b, credit_percent: Number(b.credit_percent) })) as Band[];
}

export async function loadMonthlyReport(
  supabase: SupabaseClient,
  month: Month,
  filters: ReportFilters = {},
  now: Date = new Date(),
): Promise<MonthlyReport> {
  const { start, end } = monthRange(month);
  const startIso = new Date(start).toISOString();
  const endIso = new Date(end).toISOString();

  const [bands, sitesRes, ticketsRes] = await Promise.all([
    loadBands(supabase),
    supabase
      .from("sites")
      .select(
        `id, site_code, site_name, province, municipality, provider_id,
         provider:providers ( name, short_code ), contract:contracts ( name, program )`,
      )
      .eq("active", true)
      .order("site_code"),
    // Tickets whose downtime touches the month: started before month-end and not stopped before month-start.
    supabase
      .from("tickets")
      .select("id, site_id, status, down_since, restored_at, closed_at")
      .lt("down_since", endIso)
      .neq("status", "CANCELLED")
      .or(
        `restored_at.gte.${startIso},and(restored_at.is.null,closed_at.is.null),and(restored_at.is.null,closed_at.gte.${startIso})`,
      ),
  ]);
  if (sitesRes.error) throw new Error(sitesRes.error.message);
  if (ticketsRes.error) throw new Error(ticketsRes.error.message);

  const tickets: ReportTicket[] = (ticketsRes.data ?? []).map((t) => ({
    id: t.id,
    site_id: t.site_id,
    status: t.status,
    down_since: t.down_since,
    // Approved restored_at; tickets closed before Phase 3 had no closure request → closed_at.
    stopped_at: t.restored_at ?? (t.status === "CLOSED" ? t.closed_at : null),
  }));

  let exclusions: ReportExclusion[] = [];
  const ids = tickets.map((t) => t.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("downtime_exclusions")
      .select("ticket_id, excluded_from, excluded_to, status")
      .in("ticket_id", ids.slice(i, i + 200))
      .eq("status", "approved");
    if (error) throw new Error(error.message);
    exclusions = exclusions.concat(data ?? []);
  }

  const computed = computeSiteMonths({ month, tickets, exclusions, now, bands });

  let rows: SiteRow[] = ((sitesRes.data ?? []) as unknown as SiteRec[]).map((s) => ({
    ...(computed.get(s.id) ?? emptySiteMonth(s.id, bands)),
    site_code: s.site_code,
    site_name: s.site_name,
    province: s.province,
    municipality: s.municipality,
    provider_id: s.provider_id,
    provider_name: s.provider?.name ?? "—",
    provider_code: s.provider?.short_code ?? "—",
    contract_name: s.contract?.name ?? "—",
    program: s.contract?.program ?? "—",
  }));

  if (filters.providerId) rows = rows.filter((r) => r.provider_id === filters.providerId);
  if (filters.province) rows = rows.filter((r) => r.province === filters.province);
  if (filters.contract) rows = rows.filter((r) => r.contract_name === filters.contract);

  rows.sort((a, b) => b.netMinutes - a.netMinutes || a.site_code.localeCompare(b.site_code));

  return {
    month,
    bands,
    rows,
    byProvider: group(rows, (r) => r.provider_id, (r) => r.provider_name),
    byContract: group(rows, (r) => r.contract_name, (r) => `${r.contract_name} (${r.program})`),
    byProvince: group(rows, (r) => r.province, (r) => r.province),
    totals: summarize("all", "All sites", rows),
  };
}

function summarize(key: string, label: string, rows: SiteRow[]): GroupRow {
  const sites = rows.length;
  const withCredit = rows.filter((r) => r.band.credit_percent > 0).length;
  return {
    key,
    label,
    sites,
    sitesWithDowntime: rows.filter((r) => r.netMinutes > 0).length,
    tickets: rows.reduce((t, r) => t + r.tickets, 0),
    netMinutes: rows.reduce((t, r) => t + r.netMinutes, 0),
    sitesWithCredit: withCredit,
    compliancePercent: sites ? ((sites - withCredit) / sites) * 100 : 100,
    avgAvailabilityPercent: sites ? rows.reduce((t, r) => t + r.availabilityPercent, 0) / sites : 100,
  };
}

function group(rows: SiteRow[], keyOf: (r: SiteRow) => string, labelOf: (r: SiteRow) => string): GroupRow[] {
  const map = new Map<string, SiteRow[]>();
  for (const r of rows) map.set(keyOf(r), [...(map.get(keyOf(r)) ?? []), r]);
  return [...map.entries()]
    .map(([k, rs]) => summarize(k, labelOf(rs[0]), rs))
    .sort((a, b) => b.netMinutes - a.netMinutes || a.label.localeCompare(b.label));
}
