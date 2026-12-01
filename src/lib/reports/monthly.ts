/**
 * Monthly availability and service credits per site (SPEC.md Section 3A).
 * Pure functions, no database: covered by monthly.test.ts.
 *
 *  1. Months are calendar months in Asia/Manila (UTC+8, no daylight saving).
 *  2. A site's monthly downtime = the minutes in that month covered by any of its tickets'
 *     downtime (down_since → approved restored_at, or "now" while not approved),
 *     minus approved exclusions inside those minutes. Overlaps count once.
 *  3. Tickets crossing months are split at midnight Manila.
 *  4. Open tickets keep counting: up to now in the current month, to month-end for past months.
 *  5. Cancelled tickets do not count (false alarm, duplicate, wrong site).
 *  6. The band is chosen by whole minutes (the % column is display only).
 */

export type Band = {
  downtime_from_min: number;
  downtime_to_min: number | null; // null = "and above"
  availability_label: string;
  credit_percent: number;
  extension_days: number;
};

/** SPEC 3A default table (the database copy in service_credit_bands is what the app uses). */
export const DEFAULT_BANDS: Band[] = [
  { downtime_from_min: 0, downtime_to_min: 2160, availability_label: "95 – 100%", credit_percent: 0, extension_days: 0 },
  { downtime_from_min: 2161, downtime_to_min: 4320, availability_label: "90 – 94.99%", credit_percent: 20, extension_days: 6 },
  { downtime_from_min: 4321, downtime_to_min: 8640, availability_label: "80 – 89.99%", credit_percent: 40, extension_days: 12 },
  { downtime_from_min: 8641, downtime_to_min: 12960, availability_label: "70 – 79.99%", credit_percent: 60, extension_days: 18 },
  { downtime_from_min: 12961, downtime_to_min: 21600, availability_label: "50 – 69.99%", credit_percent: 80, extension_days: 24 },
  { downtime_from_min: 21601, downtime_to_min: null, availability_label: "< 50%", credit_percent: 100, extension_days: 30 },
];

/** Band for a whole number of downtime minutes. */
export function bandFor(minutes: number, bands: Band[] = DEFAULT_BANDS): Band {
  const m = Math.max(0, Math.floor(minutes));
  const sorted = [...bands].sort((a, b) => a.downtime_from_min - b.downtime_from_min);
  for (const b of sorted) {
    if (m >= b.downtime_from_min && (b.downtime_to_min === null || m <= b.downtime_to_min)) return b;
  }
  // Gaps should not happen; fall back to the highest band that starts at or below m.
  return sorted.filter((b) => b.downtime_from_min <= m).at(-1) ?? sorted[0];
}

// ---------------------------------------------------------------------------
// Month helpers (Manila)
// ---------------------------------------------------------------------------
const H8 = 8 * 3_600_000;
const MIN = 60_000;

export type Month = { year: number; month: number }; // month 1-12

export function parseMonth(s: string | undefined | null): Month | null {
  const m = /^(\d{4})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return { year: Number(m[1]), month };
}

export function monthKey(m: Month): string {
  return `${m.year}-${String(m.month).padStart(2, "0")}`;
}

export function currentManilaMonth(now: Date = new Date()): Month {
  const d = new Date(now.getTime() + H8);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** [start, end) of the month in UTC milliseconds. */
export function monthRange(m: Month): { start: number; end: number } {
  return {
    start: Date.UTC(m.year, m.month - 1, 1) - H8,
    end: Date.UTC(m.year, m.month, 1) - H8,
  };
}

export function monthMinutes(m: Month): number {
  const { start, end } = monthRange(m);
  return (end - start) / MIN;
}

export function monthLabel(m: Month): string {
  return new Date(Date.UTC(m.year, m.month - 1, 15)).toLocaleString("en-PH", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// ---------------------------------------------------------------------------
// Intervals
// ---------------------------------------------------------------------------
type Iv = [number, number];

function merge(ivs: Iv[]): Iv[] {
  const s = ivs.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Iv[] = [];
  for (const [a, b] of s) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function totalMs(ivs: Iv[]): number {
  return ivs.reduce((t, [a, b]) => t + (b - a), 0);
}

/** Intersection of two merged interval lists. */
function intersect(a: Iv[], b: Iv[]): Iv[] {
  const out: Iv[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const s = Math.max(a[i][0], b[j][0]);
    const e = Math.min(a[i][1], b[j][1]);
    if (e > s) out.push([s, e]);
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Per-site calculation
// ---------------------------------------------------------------------------
export type ReportTicket = {
  id: string;
  site_id: string;
  status: string;
  down_since: string;
  /** Clock end: approved restored_at (or, for tickets closed before Phase 3, closed_at); null = still running. */
  stopped_at: string | null;
};

export type ReportExclusion = {
  ticket_id: string;
  excluded_from: string;
  excluded_to: string;
  status: string;
};

export type SiteMonth = {
  site_id: string;
  tickets: number;
  grossMinutes: number;
  excludedMinutes: number;
  netMinutes: number;
  availabilityPercent: number;
  band: Band;
};

export function computeSiteMonths(input: {
  month: Month;
  tickets: ReportTicket[];
  exclusions: ReportExclusion[];
  now: Date | string;
  bands?: Band[];
}): Map<string, SiteMonth> {
  return computeSiteWindow({ ...monthRange(input.month), ...input });
}

/**
 * Same rules as computeSiteMonths, for any window [start, end) in UTC milliseconds
 * (used by the date-range service report). Availability is measured against the whole window.
 */
export function computeSiteWindow(input: {
  start: number;
  end: number;
  tickets: ReportTicket[];
  exclusions: ReportExclusion[];
  now: Date | string;
  bands?: Band[];
}): Map<string, SiteMonth> {
  const { start, end } = input;
  const nowMs = new Date(input.now).getTime();
  const windowEnd = Math.min(end, nowMs); // never count the future
  const bands = input.bands ?? DEFAULT_BANDS;
  const total = (end - start) / MIN;

  const exByTicket = new Map<string, Iv[]>();
  for (const e of input.exclusions) {
    if (e.status !== "approved") continue;
    const iv: Iv = [new Date(e.excluded_from).getTime(), new Date(e.excluded_to).getTime()];
    exByTicket.set(e.ticket_id, [...(exByTicket.get(e.ticket_id) ?? []), iv]);
  }

  const bySite = new Map<string, { down: Iv[]; ex: Iv[]; tickets: number }>();
  for (const t of input.tickets) {
    if (t.status === "CANCELLED") continue;
    const a = Math.max(new Date(t.down_since).getTime(), start);
    const b = Math.min(t.stopped_at ? new Date(t.stopped_at).getTime() : nowMs, windowEnd);
    if (b <= a) continue;
    const site = bySite.get(t.site_id) ?? { down: [], ex: [], tickets: 0 };
    site.down.push([a, b]);
    site.tickets += 1;
    // exclusions only count inside this ticket's downtime within the month
    for (const [ea, eb] of exByTicket.get(t.id) ?? []) {
      site.ex.push([Math.max(ea, a), Math.min(eb, b)]);
    }
    bySite.set(t.site_id, site);
  }

  const out = new Map<string, SiteMonth>();
  for (const [siteId, s] of bySite) {
    const down = merge(s.down);
    const grossMinutes = Math.floor(totalMs(down) / MIN);
    const excludedMinutes = Math.min(grossMinutes, Math.floor(totalMs(intersect(down, merge(s.ex))) / MIN));
    const netMinutes = grossMinutes - excludedMinutes;
    out.set(siteId, {
      site_id: siteId,
      tickets: s.tickets,
      grossMinutes,
      excludedMinutes,
      netMinutes,
      availabilityPercent: Math.max(0, ((total - netMinutes) / total) * 100),
      band: bandFor(netMinutes, bands),
    });
  }
  return out;
}

/** A site with no downtime this month. */
export function emptySiteMonth(siteId: string, bands: Band[] = DEFAULT_BANDS): SiteMonth {
  return {
    site_id: siteId,
    tickets: 0,
    grossMinutes: 0,
    excludedMinutes: 0,
    netMinutes: 0,
    availabilityPercent: 100,
    band: bandFor(0, bands),
  };
}
