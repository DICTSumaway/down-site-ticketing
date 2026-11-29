import { describe, expect, it } from "vitest";
import {
  bandFor,
  computeSiteMonths,
  currentManilaMonth,
  monthMinutes,
  monthRange,
  type ReportExclusion,
  type ReportTicket,
} from "./monthly";

const JAN = { year: 2027, month: 1 };
const FEB = { year: 2027, month: 2 };
const NOV = { year: 2026, month: 11 };
const AFTER = "2027-06-01T00:00:00Z";

function t(id: string, site: string, down: string, stopped: string | null, status = "CLOSED"): ReportTicket {
  return { id, site_id: site, status, down_since: down, stopped_at: stopped };
}

describe("SPEC 3A bands: minutes decide, boundaries exact", () => {
  it.each([
    [0, 0, 0],
    [2160, 0, 0],
    [2161, 20, 6],
    [4320, 20, 6],
    [4321, 40, 12],
    [8640, 40, 12],
    [8641, 60, 18],
    [12960, 60, 18],
    [12961, 80, 24],
    [21600, 80, 24],
    [21601, 100, 30],
    [44640, 100, 30],
  ])("%i min → %i%% credit, %i extension days", (min, credit, days) => {
    const b = bandFor(min);
    expect(b.credit_percent).toBe(credit);
    expect(b.extension_days).toBe(days);
  });
});

describe("Manila months", () => {
  it("month starts and ends at midnight Manila (16:00 UTC the day before)", () => {
    const r = monthRange(FEB);
    expect(new Date(r.start).toISOString()).toBe("2027-01-31T16:00:00.000Z");
    expect(new Date(r.end).toISOString()).toBe("2027-02-28T16:00:00.000Z");
    expect(monthMinutes(FEB)).toBe(28 * 1440);
  });

  it("current month follows Manila, not UTC", () => {
    expect(currentManilaMonth(new Date("2026-11-30T17:00:00Z"))).toEqual({ year: 2026, month: 12 });
  });
});

describe("SPEC 3A per-site monthly downtime", () => {
  it("rule 3: a ticket crossing months is split at midnight Manila (240 + 240 min)", () => {
    const tickets = [t("a", "S1", "2027-01-31T20:00:00+08:00", "2027-02-01T04:00:00+08:00")];
    const jan = computeSiteMonths({ month: JAN, tickets, exclusions: [], now: AFTER }).get("S1")!;
    const feb = computeSiteMonths({ month: FEB, tickets, exclusions: [], now: AFTER }).get("S1")!;
    expect(jan.netMinutes).toBe(240);
    expect(feb.netMinutes).toBe(240);
  });

  it("rule 2: several tickets in a month add up (3 × 20 h = 60 h → 20% band)", () => {
    const tickets = [
      t("a", "S1", "2027-01-02T00:00:00+08:00", "2027-01-02T20:00:00+08:00"),
      t("b", "S1", "2027-01-10T00:00:00+08:00", "2027-01-10T20:00:00+08:00"),
      t("c", "S1", "2027-01-20T00:00:00+08:00", "2027-01-20T20:00:00+08:00"),
    ];
    const s = computeSiteMonths({ month: JAN, tickets, exclusions: [], now: AFTER }).get("S1")!;
    expect(s.netMinutes).toBe(3600);
    expect(s.tickets).toBe(3);
    expect(s.band.credit_percent).toBe(20);
  });

  it("overlapping tickets on the same site count each minute once", () => {
    const tickets = [
      t("a", "S1", "2027-01-02T00:00:00+08:00", "2027-01-02T10:00:00+08:00"),
      t("b", "S1", "2027-01-02T05:00:00+08:00", "2027-01-02T12:00:00+08:00"),
    ];
    const s = computeSiteMonths({ month: JAN, tickets, exclusions: [], now: AFTER }).get("S1")!;
    expect(s.netMinutes).toBe(12 * 60);
  });

  it("rule 4: an open ticket counts to month-end for a past month and up to now for the current month", () => {
    const tickets = [t("a", "S1", "2027-01-30T00:00:00+08:00", null, "IN_PROGRESS")];
    const jan = computeSiteMonths({ month: JAN, tickets, exclusions: [], now: AFTER }).get("S1")!;
    expect(jan.netMinutes).toBe(2 * 1440); // Jan 30 00:00 → Feb 1 00:00
    const febSoFar = computeSiteMonths({ month: FEB, tickets, exclusions: [], now: "2027-02-03T12:00:00+08:00" }).get("S1")!;
    expect(febSoFar.netMinutes).toBe(2.5 * 1440); // Feb 1 00:00 → Feb 3 12:00 (now)
  });

  it("rule 5: cancelled tickets do not count", () => {
    const tickets = [t("a", "S1", "2027-01-02T00:00:00+08:00", null, "CANCELLED")];
    expect(computeSiteMonths({ month: JAN, tickets, exclusions: [], now: AFTER }).size).toBe(0);
  });

  it("approved exclusions are subtracted only inside the ticket's downtime and the month; others ignored", () => {
    const tickets = [t("a", "S1", "2027-01-31T20:00:00+08:00", "2027-02-01T04:00:00+08:00")];
    const exclusions: ReportExclusion[] = [
      // 23:00 Jan 31 → 01:00 Feb 1 : 60 min in Jan, 60 min in Feb
      { ticket_id: "a", excluded_from: "2027-01-31T23:00:00+08:00", excluded_to: "2027-02-01T01:00:00+08:00", status: "approved" },
      { ticket_id: "a", excluded_from: "2027-02-01T02:00:00+08:00", excluded_to: "2027-02-01T03:00:00+08:00", status: "rejected" },
    ];
    const jan = computeSiteMonths({ month: JAN, tickets, exclusions, now: AFTER }).get("S1")!;
    const feb = computeSiteMonths({ month: FEB, tickets, exclusions, now: AFTER }).get("S1")!;
    expect([jan.grossMinutes, jan.excludedMinutes, jan.netMinutes]).toEqual([240, 60, 180]);
    expect([feb.grossMinutes, feb.excludedMinutes, feb.netMinutes]).toEqual([240, 60, 180]);
  });

  it("boundary through exclusions: 2,281 min with a 120-min exclusion = 2,161 net → 20% credit", () => {
    const tickets = [t("a", "S1", "2026-11-05T08:00:00+08:00", "2026-11-06T22:01:00+08:00")];
    const exclusions = [
      { ticket_id: "a", excluded_from: "2026-11-05T12:00:00+08:00", excluded_to: "2026-11-05T14:00:00+08:00", status: "approved" },
    ];
    const s = computeSiteMonths({ month: NOV, tickets, exclusions, now: AFTER }).get("S1")!;
    expect([s.grossMinutes, s.excludedMinutes, s.netMinutes]).toEqual([2281, 120, 2161]);
    expect(s.band.credit_percent).toBe(20);
    expect(s.band.extension_days).toBe(6);
  });

  it("availability % is display only, from the real month length", () => {
    const tickets = [t("a", "S1", "2026-11-01T00:00:00+08:00", "2026-11-02T12:00:00+08:00")];
    const s = computeSiteMonths({ month: NOV, tickets, exclusions: [], now: AFTER }).get("S1")!;
    expect(s.netMinutes).toBe(2160);
    expect(s.availabilityPercent).toBeCloseTo(95, 5); // 30-day month: exactly 95%
    expect(s.band.credit_percent).toBe(0);
  });
});
