/**
 * Monthly Service Report + Monthly Downtime Report for any date range (one per site).
 * Pure functions, no database: covered by service-report.test.ts.
 * Downtime uses the same rules as the monthly report (./monthly.ts).
 */
import {
  bandFor,
  computeSiteWindow,
  DEFAULT_BANDS,
  monthRange,
  type Band,
  type ReportExclusion,
  type ReportTicket,
} from "./monthly";

const H8 = 8 * 3_600_000;
const DAY = 86_400_000;
const MIN = 60_000;

/** A period of whole Manila days: from 00:00 of `from` to 24:00 of `to`. */
export type Period = { from: string; to: string }; // YYYY-MM-DD

export function parseDay(s: string | undefined | null): string | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? s : null;
}

/** [start, end) in UTC milliseconds. */
export function periodRange(p: Period): { start: number; end: number } {
  const ms = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d) - H8;
  };
  return { start: ms(p.from), end: ms(p.to) + DAY };
}

export function periodLabel(p: Period): string {
  const f = (s: string) =>
    new Date(`${s}T00:00:00Z`).toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  return p.from === p.to ? f(p.from) : `${f(p.from)} – ${f(p.to)}`;
}

/** The current Manila month so far: 1st of the month → today. */
export function defaultPeriod(now: Date = new Date()): Period {
  const d = new Date(now.getTime() + H8);
  const iso = d.toISOString().slice(0, 10);
  return { from: `${iso.slice(0, 8)}01`, to: iso };
}

export type LogTicket = ReportTicket & { ticket_no: string; issue: string };
export type LogExclusion = ReportExclusion & { type: string; remarks: string };

export type OutageLog = {
  ticket_no: string;
  reported: string; // ISO
  resolved: string | null; // ISO, null = still down
  /** net minutes of this ticket inside the period */
  minutes: number;
  excludedMinutes: number;
  remarks: string;
};

export type SiteServiceReport = {
  site_id: string;
  netMinutes: number;
  availabilityPercent: number;
  /** Sum over each calendar month in the period of that month's band extension days. */
  extensionDays: number;
  logs: OutageLog[];
  exemptions: string[];
};

/** Calendar months (Manila) overlapping [start, end), clipped to the window. */
function monthSlices(start: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const d = new Date(start + H8);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + 1;
  for (;;) {
    const r = monthRange({ year: y, month: m });
    if (r.start >= end) break;
    out.push({ start: Math.max(r.start, start), end: Math.min(r.end, end) });
    m += 1;
    if (m === 13) { m = 1; y += 1; }
  }
  return out;
}

export function computeServiceReports(input: {
  period: Period;
  siteIds: string[];
  tickets: LogTicket[];
  exclusions: LogExclusion[];
  now: Date | string;
  bands?: Band[];
  /** Label for the exclusion type, e.g. power_interruption → "Power interruption". */
  exclusionLabel?: (type: string) => string;
}): Map<string, SiteServiceReport> {
  const { start, end } = periodRange(input.period);
  const bands = input.bands ?? DEFAULT_BANDS;
  const label = input.exclusionLabel ?? ((t: string) => t);
  const base = { tickets: input.tickets, exclusions: input.exclusions, now: input.now, bands };

  const whole = computeSiteWindow({ start, end, ...base });
  const slices = monthSlices(start, end).map((s) => computeSiteWindow({ ...s, ...base }));
  const nowMs = new Date(input.now).getTime();

  const out = new Map<string, SiteServiceReport>();
  for (const siteId of input.siteIds) {
    const w = whole.get(siteId);
    const net = w?.netMinutes ?? 0;
    const extensionDays = slices.reduce((t, s) => t + (s.get(siteId) ? s.get(siteId)!.band.extension_days : bandFor(0, bands).extension_days), 0);

    const siteTickets = input.tickets
      .filter((t) => t.site_id === siteId && t.status !== "CANCELLED")
      .filter((t) => new Date(t.down_since).getTime() < Math.min(end, nowMs))
      .filter((t) => !t.stopped_at || new Date(t.stopped_at).getTime() > start)
      .sort((a, b) => a.down_since.localeCompare(b.down_since));

    const logs: OutageLog[] = [];
    const exemptions: string[] = [];
    for (const t of siteTickets) {
      const exs = input.exclusions.filter((e) => e.ticket_id === t.id && e.status === "approved");
      const one = computeSiteWindow({ start, end, tickets: [t], exclusions: exs, now: input.now, bands }).get(siteId);
      const minutes = one?.netMinutes ?? 0;
      const excluded = one?.excludedMinutes ?? 0;
      const parts = [`Ticket ${t.ticket_no}`, t.issue];
      if (excluded > 0) parts.push(`${excluded.toLocaleString()} min excluded`);
      if (!t.stopped_at) parts.push("still down");
      logs.push({
        ticket_no: t.ticket_no,
        reported: t.down_since,
        resolved: t.stopped_at,
        minutes,
        excludedMinutes: excluded,
        remarks: parts.join(" · "),
      });
      for (const e of exs) {
        const a = Math.max(new Date(e.excluded_from).getTime(), start);
        const b = Math.min(new Date(e.excluded_to).getTime(), end);
        if (b <= a) continue;
        exemptions.push(`${t.ticket_no} – ${label(e.type)}: ${e.remarks} (${Math.floor((b - a) / MIN).toLocaleString()} min)`);
      }
    }

    out.set(siteId, {
      site_id: siteId,
      netMinutes: net,
      availabilityPercent: w?.availabilityPercent ?? 100,
      extensionDays,
      logs,
      exemptions,
    });
  }
  return out;
}

/** Network Logs photos: at most this many per box (one-site reports). */
export const MAX_PHOTOS_PER_BOX = 6;
