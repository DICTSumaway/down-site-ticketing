/**
 * Phase 4 "Done when": monthly downtime per provider/site matches manual computation, including a
 * ticket that crosses months, an open ticket and an exclusion; band boundaries pick the right credit.
 *
 * Uses four FIXED test outages in October 2026 on Bravo sites (created once, reused every run, so
 * the expected numbers never change). Times are Manila (UTC+8).
 *
 *   Site          Outage (Manila)                         Manual computation for OCTOBER 2026
 *   TEST-R3-0007  Oct 5 08:00 → Oct 6 22:01, excl 2 h     2,281 − 120 = 2,161 min → 20% / 6 days (boundary)
 *   TEST-R3-0008  Oct 31 20:00 → Nov 1 04:00              240 min in Oct (+240 in Nov)  → 0%
 *   TEST-R3-0009  Oct 10 08:00 → Oct 11 20:00             2,160 min                     → 0% (boundary)
 *   TEST-R3-0010  Oct 30 00:00 → still OPEN               2 days to month-end = 2,880   → 20% / 6 days
 *
 * NOTE: the TEST-R3-0010 fixture stays open on purpose (an "open ticket" case), so that test site
 * always shows one active ticket.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { toCsv } from "@/lib/reports/export";
import { loadMonthlyReport, type MonthlyReport } from "@/lib/reports/load";
import { closureAnswers, closureFiles, signIn, siteId, uploadPng } from "./helpers";

const TAG = "[report fixture v1: do not edit]";
const OCT = { year: 2026, month: 10 };

type Fixture = {
  code: string;
  down: string;
  restored: string | null;
  exclusion?: { from: string; to: string };
};

const FIXTURES: Fixture[] = [
  {
    code: "TEST-R3-0007",
    down: "2026-10-05T08:00:00+08:00",
    restored: "2026-10-06T22:01:00+08:00",
    exclusion: { from: "2026-10-05T12:00:00+08:00", to: "2026-10-05T14:00:00+08:00" },
  },
  { code: "TEST-R3-0008", down: "2026-10-31T20:00:00+08:00", restored: "2026-11-01T04:00:00+08:00" },
  { code: "TEST-R3-0009", down: "2026-10-10T08:00:00+08:00", restored: "2026-10-11T20:00:00+08:00" },
  { code: "TEST-R3-0010", down: "2026-10-30T00:00:00+08:00", restored: null },
];

let eng: SupabaseClient, alpha: SupabaseClient, bravo: SupabaseClient;

/** Creates the fixture outage once (idempotent). */
async function ensureFixture(f: Fixture): Promise<void> {
  const sid = await siteId(eng, f.code);
  const { data: existing } = await eng.from("tickets").select("id, status").eq("site_id", sid).eq("description", TAG);
  const wanted = f.restored ? "CLOSED" : "IN_PROGRESS";
  if (existing?.some((t) => t.status === wanted)) return;
  // A half-made fixture from an interrupted run: cancel it (cancelled tickets do not count).
  for (const t of existing ?? []) {
    if (t.status !== "CANCELLED") {
      await eng.rpc("change_ticket_status", { p_ticket_id: t.id, p_to_status: "CANCELLED", p_remarks: "Interrupted fixture setup" });
    }
  }

  const { data: ticket, error } = await eng.rpc("create_ticket", {
    p_site_id: sid,
    p_issue_category: "no_internet",
    p_description: TAG,
    p_down_since: new Date(f.down).toISOString(),
  });
  if (error) throw new Error(`Cannot create fixture on ${f.code}: ${error.message}`);
  for (const to of ["ACKNOWLEDGED", "IN_PROGRESS"]) {
    const r = await bravo.rpc("change_ticket_status", { p_ticket_id: ticket.id, p_to_status: to });
    if (r.error) throw r.error;
  }
  if (f.exclusion) {
    const proof = await uploadPng(bravo, ticket.id, "exclusion_proof");
    const { data: ex, error: exErr } = await bravo.rpc("request_exclusion", {
      p_ticket_id: ticket.id,
      p_exclusion_type: "power_interruption",
      p_excluded_from: new Date(f.exclusion.from).toISOString(),
      p_excluded_to: new Date(f.exclusion.to).toISOString(),
      p_remarks: "[fixture] brownout",
      p_files: [proof],
    });
    if (exErr) throw exErr;
    const r = await eng.rpc("review_exclusion", { p_exclusion_id: ex.id, p_approve: true });
    if (r.error) throw r.error;
  }
  if (f.restored) {
    const files = await closureFiles(bravo, ticket.id);
    const { data: req, error: subErr } = await bravo.rpc(
      "submit_closure_request",
      closureAnswers(ticket.id, new Date(f.restored).toISOString(), files),
    );
    if (subErr) throw subErr;
    const r = await eng.rpc("review_closure_request", { p_request_id: req.id, p_approve: true });
    if (r.error) throw r.error;
  }
}

let report: MonthlyReport;
const row = (r: MonthlyReport, code: string) => r.rows.find((x) => x.site_code === code)!;

beforeAll(async () => {
  [eng, alpha, bravo] = await Promise.all([signIn("ENGINEER"), signIn("PROVIDER_ALPHA"), signIn("PROVIDER_BRAVO")]);
  for (const f of FIXTURES) await ensureFixture(f);
  report = await loadMonthlyReport(eng, OCT);
}, 180_000);

describe("October 2026 report matches the manual computation", () => {
  it("exclusion + boundary: TEST-R3-0007 = 2,281 − 120 = 2,161 min → 20% credit, 6 days", () => {
    const r = row(report, "TEST-R3-0007");
    expect([r.grossMinutes, r.excludedMinutes, r.netMinutes]).toEqual([2281, 120, 2161]);
    expect([r.band.credit_percent, r.band.extension_days]).toEqual([20, 6]);
  });

  it("cross-month: TEST-R3-0008 counts only the October part (240 min) → 0%", () => {
    const r = row(report, "TEST-R3-0008");
    expect(r.netMinutes).toBe(240);
    expect(r.band.credit_percent).toBe(0);
  });

  it("boundary: TEST-R3-0009 = exactly 2,160 min → still 0%", () => {
    const r = row(report, "TEST-R3-0009");
    expect(r.netMinutes).toBe(2160);
    expect(r.band.credit_percent).toBe(0);
  });

  it("open ticket: TEST-R3-0010 counts to the end of October = 2,880 min → 20%", () => {
    const r = row(report, "TEST-R3-0010");
    expect(r.netMinutes).toBe(2880);
    expect(r.band.credit_percent).toBe(20);
  });

  it("cross-month: the other 240 min of TEST-R3-0008 land in November", async () => {
    const nov = await loadMonthlyReport(eng, { year: 2026, month: 11 }, { providerId: row(report, "TEST-R3-0008").provider_id });
    expect(row(nov, "TEST-R3-0008").netMinutes).toBeGreaterThanOrEqual(240);
    // October 31 21:00 → November: the fixture alone gives exactly 240 in November
    const { data: others } = await eng
      .from("tickets")
      .select("id")
      .eq("site_id", row(nov, "TEST-R3-0008").site_id)
      .neq("description", TAG)
      .neq("status", "CANCELLED")
      .gte("down_since", "2026-10-31T16:00:00Z");
    if ((others ?? []).length === 0) expect(row(nov, "TEST-R3-0008").netMinutes).toBe(240);
  });

  it("provider totals equal the sum of their sites; the four fixtures add up to 7,441 min", () => {
    const bravoId = row(report, "TEST-R3-0007").provider_id;
    const g = report.byProvider.find((x) => x.key === bravoId)!;
    const bravoRows = report.rows.filter((r) => r.provider_id === bravoId);
    expect(g.netMinutes).toBe(bravoRows.reduce((t, r) => t + r.netMinutes, 0));
    const fixtures = ["TEST-R3-0007", "TEST-R3-0008", "TEST-R3-0009", "TEST-R3-0010"].map((c) => row(report, c).netMinutes);
    expect(fixtures.reduce((a, b) => a + b, 0)).toBe(2161 + 240 + 2160 + 2880);
    expect(g.sitesWithCredit).toBeGreaterThanOrEqual(2);
  });

  it("provider reports are isolated: Bravo sees the same numbers, Alpha sees no Bravo sites", async () => {
    const asBravo = await loadMonthlyReport(bravo, OCT);
    expect(row(asBravo, "TEST-R3-0007").netMinutes).toBe(2161);
    expect(asBravo.rows.every((r) => r.provider_id === row(report, "TEST-R3-0007").provider_id)).toBe(true);
    const asAlpha = await loadMonthlyReport(alpha, OCT);
    expect(asAlpha.rows.some((r) => r.site_code === "TEST-R3-0007")).toBe(false);
  });

  it("the CSV export carries the same figures", () => {
    const csv = toCsv(report);
    const line = csv.split("\r\n").find((l) => l.startsWith("TEST-R3-0007,"))!;
    expect(line).toContain(",2281,120,2161,");
    expect(line).toMatch(/,20,6$/);
  });
});
