import "server-only";
/**
 * Loads data for the Monthly Service + Downtime Report (Word) of one contract over a date range.
 * Runs as the signed-in user, so Row-Level Security applies (a provider only gets its own sites).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ISSUE_CATEGORY_LABELS, type IssueCategory } from "@/lib/tickets/rules";
import { EXCLUSION_TYPE_LABELS, type ExclusionType } from "@/lib/tickets/types";
import { formatManila } from "@/lib/time";
import { loadBands } from "./load";
import { buildServiceReportDocx, type Photo, type ServiceDocSite } from "./service-docx";
import { computeServiceReports, periodLabel, periodRange, type LogExclusion, type LogTicket, type Period } from "./service-report";

type SiteRec = {
  id: string;
  site_code: string;
  site_name: string;
  barangay: string | null;
  municipality: string;
  province: string;
  provider: { name: string } | null;
  contract: { name: string; program: string } | null;
};

export async function buildContractServiceReport(
  supabase: SupabaseClient,
  /** Give a contract (all its sites) or a siteCode (that one site). Photos are used for a one-site report. */
  opts: { contract?: string; siteCode?: string; period: Period; preparedBy: string; photos?: { box1: Photo[]; box2: Photo[] }; now?: Date },
): Promise<Buffer> {
  const { start, end } = periodRange(opts.period);
  const startIso = new Date(start).toISOString();
  const endIso = new Date(end).toISOString();

  let siteQuery = supabase
    .from("sites")
    .select("id, site_code, site_name, barangay, municipality, province, provider:providers ( name ), contract:contracts ( name, program )")
    .eq("active", true)
    .order("site_code");
  if (opts.siteCode) {
    siteQuery = siteQuery.eq("site_code", opts.siteCode);
  } else {
    if (!opts.contract) throw new Error("Choose a contract or a site.");
    const { data: contract, error: cErr } = await supabase.from("contracts").select("id").eq("name", opts.contract).maybeSingle();
    if (cErr) throw new Error(cErr.message);
    if (!contract) throw new Error(`Contract not found: ${opts.contract}`);
    siteQuery = siteQuery.eq("contract_id", contract.id);
  }
  const { data: siteData, error: sErr } = await siteQuery;
  if (sErr) throw new Error(sErr.message);
  const sites = (siteData ?? []) as unknown as SiteRec[];
  if (opts.siteCode && sites.length === 0) throw new Error(`Site not found: ${opts.siteCode}`);
  const siteIds = sites.map((s) => s.id);

  // Tickets of these sites whose downtime touches the period (same filter as the monthly report).
  let tickets: LogTicket[] = [];
  for (let i = 0; i < siteIds.length; i += 200) {
    const { data, error } = await supabase
      .from("tickets")
      .select("id, ticket_no, site_id, status, issue_category, down_since, restored_at, closed_at")
      .in("site_id", siteIds.slice(i, i + 200))
      .lt("down_since", endIso)
      .neq("status", "CANCELLED")
      .or(`restored_at.gte.${startIso},and(restored_at.is.null,closed_at.is.null),and(restored_at.is.null,closed_at.gte.${startIso})`);
    if (error) throw new Error(error.message);
    tickets = tickets.concat(
      (data ?? []).map((t) => ({
        id: t.id,
        ticket_no: t.ticket_no,
        site_id: t.site_id,
        status: t.status,
        issue: ISSUE_CATEGORY_LABELS[t.issue_category as IssueCategory] ?? t.issue_category,
        down_since: t.down_since,
        stopped_at: t.restored_at ?? (t.status === "CLOSED" ? t.closed_at : null),
      })),
    );
  }

  let exclusions: LogExclusion[] = [];
  const ids = tickets.map((t) => t.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("downtime_exclusions")
      .select("ticket_id, excluded_from, excluded_to, status, exclusion_type, remarks")
      .in("ticket_id", ids.slice(i, i + 200))
      .eq("status", "approved");
    if (error) throw new Error(error.message);
    exclusions = exclusions.concat((data ?? []).map((e) => ({ ...e, type: e.exclusion_type })));
  }

  const bands = await loadBands(supabase);
  const computed = computeServiceReports({
    period: opts.period,
    siteIds,
    tickets,
    exclusions,
    now: opts.now ?? new Date(),
    bands,
    exclusionLabel: (t) => EXCLUSION_TYPE_LABELS[t as ExclusionType] ?? t,
  });

  const docSites: ServiceDocSite[] = sites.map((s) => {
    const r = computed.get(s.id)!;
    const place = [s.barangay, s.municipality, s.province].filter(Boolean).join(", ");
    return {
      project: s.contract ? `${s.contract.name} (${s.contract.program})` : "-",
      provider: s.provider?.name ?? "-",
      siteName: s.site_name,
      siteCode: s.site_code,
      location: `${s.site_name}, ${place}`,
      netMinutes: r.netMinutes,
      availabilityPercent: r.availabilityPercent,
      extensionDays: r.extensionDays,
      logs: r.logs,
      exemptions: r.exemptions,
    };
  });

  return buildServiceReportDocx({
    periodLabel: periodLabel(opts.period),
    preparedBy: opts.preparedBy,
    sites: docSites,
    formatTime: (iso) => formatManila(iso),
    photos: opts.photos,
  });
}
