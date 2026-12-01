import { describe, expect, it } from "vitest";
import { computeSiteMonths } from "./monthly";
import { computeServiceReports, parseDay, periodLabel, periodRange, type LogTicket } from "./service-report";

// Manila time helper: "2026-11-03 08:00" (UTC+8) → ISO
const mnl = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`).toISOString();

const t = (id: string, site: string, from: string, to: string | null, status = to ? "CLOSED" : "OPEN"): LogTicket => ({
  id, site_id: site, status, down_since: mnl(from), stopped_at: to ? mnl(to) : null, ticket_no: `R3-2026-${id}`, issue: "No internet",
});

describe("service report periods", () => {
  it("parses only real dates", () => {
    expect(parseDay("2026-11-30")).toBe("2026-11-30");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("nope")).toBeNull();
  });

  it("covers whole Manila days", () => {
    const { start, end } = periodRange({ from: "2026-11-01", to: "2026-11-30" });
    expect(new Date(start).toISOString()).toBe("2026-10-31T16:00:00.000Z");
    expect((end - start) / 60_000).toBe(30 * 1440);
  });

  it("labels the period", () => {
    expect(periodLabel({ from: "2026-11-01", to: "2026-11-30" })).toContain("November");
  });
});

describe("computeServiceReports", () => {
  const now = mnl("2026-12-15 00:00");

  it("a full month gives the same numbers as the monthly report (32-hour example)", () => {
    // 32 hours down = 1,920 minutes in November
    const tickets = [t("00001", "S1", "2026-11-03 08:00", "2026-11-04 16:00")];
    const r = computeServiceReports({ period: { from: "2026-11-01", to: "2026-11-30" }, siteIds: ["S1"], tickets, exclusions: [], now });
    const m = computeSiteMonths({ month: { year: 2026, month: 11 }, tickets, exclusions: [], now }).get("S1")!;
    const s = r.get("S1")!;
    expect(s.netMinutes).toBe(1920);
    expect(s.netMinutes).toBe(m.netMinutes);
    expect(s.availabilityPercent).toBeCloseTo(m.availabilityPercent, 10);
    expect(s.extensionDays).toBe(0); // 1,920 min is inside the 0% band
    expect(s.logs).toHaveLength(1);
    expect(s.logs[0].minutes).toBe(1920);
  });

  it("clips a ticket to the period and measures availability against the period", () => {
    // down 2026-11-09 12:00 → 11-11 00:00 = 36 h; period 10–11 Nov counts 24 h of it
    const tickets = [t("00002", "S1", "2026-11-09 12:00", "2026-11-11 00:00")];
    const s = computeServiceReports({ period: { from: "2026-11-10", to: "2026-11-11" }, siteIds: ["S1"], tickets, exclusions: [], now }).get("S1")!;
    expect(s.netMinutes).toBe(1440);
    expect(s.availabilityPercent).toBeCloseTo(50, 10);
  });

  it("subtracts approved exclusions and lists them as exemptions", () => {
    const tickets = [t("00003", "S1", "2026-11-05 00:00", "2026-11-05 10:00")];
    const exclusions = [
      { ticket_id: "00003", excluded_from: mnl("2026-11-05 02:00"), excluded_to: mnl("2026-11-05 04:00"), status: "approved", type: "power_interruption", remarks: "Brownout" },
      { ticket_id: "00003", excluded_from: mnl("2026-11-05 05:00"), excluded_to: mnl("2026-11-05 06:00"), status: "pending", type: "force_majeure", remarks: "Not yet" },
    ];
    const s = computeServiceReports({ period: { from: "2026-11-01", to: "2026-11-30" }, siteIds: ["S1"], tickets, exclusions, now }).get("S1")!;
    expect(s.netMinutes).toBe(480);
    expect(s.logs[0].excludedMinutes).toBe(120);
    expect(s.exemptions).toHaveLength(1);
    expect(s.exemptions[0]).toContain("Brownout");
  });

  it("adds service extension per calendar month", () => {
    // 3 days down in Oct (4,320 min: band 20%/6 days) and 2 days in Nov (2,880 min: band 20%/6 days)
    const tickets = [
      t("00004", "S1", "2026-10-10 00:00", "2026-10-13 00:00"),
      t("00005", "S1", "2026-11-10 00:00", "2026-11-12 00:00"),
    ];
    const s = computeServiceReports({ period: { from: "2026-10-01", to: "2026-11-30" }, siteIds: ["S1"], tickets, exclusions: [], now }).get("S1")!;
    expect(s.netMinutes).toBe(4320 + 2880);
    expect(s.extensionDays).toBe(6 + 6);
  });

  it("ignores cancelled tickets and sites with no downtime show 100%", () => {
    const tickets = [t("00006", "S1", "2026-11-05 00:00", "2026-11-06 00:00", "CANCELLED")];
    const r = computeServiceReports({ period: { from: "2026-11-01", to: "2026-11-30" }, siteIds: ["S1", "S2"], tickets, exclusions: [], now });
    expect(r.get("S1")!.netMinutes).toBe(0);
    expect(r.get("S1")!.logs).toHaveLength(0);
    expect(r.get("S2")!.availabilityPercent).toBe(100);
  });

  it("an open ticket counts up to now and is marked still down", () => {
    const tickets = [t("00007", "S1", "2026-12-14 00:00", null)];
    const s = computeServiceReports({ period: { from: "2026-12-01", to: "2026-12-31" }, siteIds: ["S1"], tickets, exclusions: [], now }).get("S1")!;
    expect(s.netMinutes).toBe(1440);
    expect(s.logs[0].resolved).toBeNull();
    expect(s.logs[0].remarks).toContain("still down");
  });
});
