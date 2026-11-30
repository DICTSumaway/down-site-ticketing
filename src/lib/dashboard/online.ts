/**
 * Online / offline sites for the dashboard (Joshua, 2026-11-30):
 * a site is OFFLINE when it has an unfinished ticket (Open, Acknowledged, In progress or
 * Pending verification); every other active site is ONLINE.
 */

export type SiteForStatus = { id: string; province: string | null; contract: string | null };

export type OnlineRow = { label: string; sites: number; online: number; offline: number; onlinePct: number };

export function pct(part: number, whole: number): number {
  return whole === 0 ? 100 : (part / whole) * 100;
}

function row(label: string, sites: number, offline: number): OnlineRow {
  return { label, sites, online: sites - offline, offline, onlinePct: pct(sites - offline, sites) };
}

/** Totals plus one row per province and per contract (worst first, then by name). */
export function onlineSummary(sites: SiteForStatus[], offlineSiteIds: Iterable<string>) {
  const down = new Set(offlineSiteIds);
  const group = (keyOf: (s: SiteForStatus) => string) => {
    const m = new Map<string, { sites: number; offline: number }>();
    for (const s of sites) {
      const k = keyOf(s);
      const g = m.get(k) ?? { sites: 0, offline: 0 };
      g.sites++;
      if (down.has(s.id)) g.offline++;
      m.set(k, g);
    }
    return [...m.entries()]
      .map(([label, g]) => row(label, g.sites, g.offline))
      .sort((a, b) => a.onlinePct - b.onlinePct || a.label.localeCompare(b.label));
  };
  const offline = sites.filter((s) => down.has(s.id)).length;
  return {
    total: row("All sites", sites.length, offline),
    byProvince: group((s) => s.province || "—"),
    byContract: group((s) => s.contract || "No contract"),
  };
}
