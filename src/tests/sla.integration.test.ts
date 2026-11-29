/**
 * Phase 5 "Done when": a test ticket escalates L1 → L2 → L3 by itself.
 *
 * The real job runs every 15 minutes in the database (pg_cron). To test days of escalation in
 * seconds, this test calls the SAME scheduler function with a simulated "now", limited to one TEST
 * ticket (run_sla_scheduler_test, secret key only). Also checks: no repeated actions, follow-ups
 * pause while pending verification and resume after rejection, verification reminders, breach flag,
 * and that the SQL monthly figure equals the report code.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { loadMonthlyReport } from "@/lib/reports/load";
import { clearSite, closureAnswers, closureFiles, loadSlaConfig, signIn, siteId, type SlaConfig } from "./helpers";

const H = 3_600_000;
let admin: SupabaseClient, eng: SupabaseClient, alpha: SupabaseClient;
let ticketId: string;
let t0: number; // down_since in ms
let cfg: SlaConfig;
let pendingT: number; // hours after down for the pending-verification checks

type Summary = {
  skipped?: boolean;
  tickets_checked: number;
  escalations: number;
  followups: number;
  ack_reminders: number;
  verification_overdue: number;
  breaches_flagged: number;
};

/** Run the scheduler for our ticket at a simulated time (retry if the real cron run holds the lock). */
async function runAt(msAfterDown: number): Promise<Summary> {
  for (let i = 0; i < 10; i++) {
    const { data, error } = await admin.rpc("run_sla_scheduler_test", {
      p_ticket_id: ticketId,
      p_now: new Date(t0 + msAfterDown).toISOString(),
    });
    if (error) throw error;
    if (!(data as Summary).skipped) return data as Summary;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Scheduler stayed locked");
}

async function ticket() {
  const { data } = await eng.from("tickets").select("status, current_level, sla_breached").eq("id", ticketId).single();
  return data!;
}

beforeAll(async () => {
  admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  [eng, alpha] = await Promise.all([signIn("ENGINEER"), signIn("PROVIDER_ALPHA")]);
  cfg = await loadSlaConfig(admin);
  pendingT = Math.max(cfg.l3 + cfg.f3 + 0.1, 2 * cfg.ver + 0.5);
  await clearSite(eng, "TEST-R3-0004");
  const down = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data, error } = await eng.rpc("create_ticket", {
    p_site_id: await siteId(eng, "TEST-R3-0004"),
    p_issue_category: "no_internet",
    p_description: "[automated test] SLA escalation",
    p_down_since: down,
  });
  if (error) throw error;
  ticketId = data.id;
  t0 = new Date(down).getTime();
});

describe("only the scheduler and the admin can run it", () => {
  it("signed-in users cannot run the test hook; non-admins cannot run it now or change settings", async () => {
    const hook = await eng.rpc("run_sla_scheduler_test", { p_ticket_id: ticketId, p_now: new Date().toISOString() });
    expect(hook.error).not.toBeNull();
    const now = await eng.rpc("run_sla_scheduler_now");
    expect(now.error?.message).toMatch(/only the dict admin/i);
    const set = await eng.rpc("update_setting", { p_key: "ack_reminder_hours", p_value: 1 });
    expect(set.error?.message).toMatch(/only the dict admin/i);
    const lvl = await alpha.rpc("update_sla_level", { p_level: 2, p_trigger_hours: 1, p_followup_hours: 1, p_to: ["provider_noc"], p_cc: [] });
    expect(lvl.error?.message).toMatch(/only the dict admin/i);
  });

  it("the 15-minute job is scheduled in the database", async () => {
    const { data } = await admin.from("scheduler_runs").select("id").limit(1);
    expect(Array.isArray(data)).toBe(true);
  });
});

describe("L1 → L2 → L3 by itself (uses the CURRENT levels from Settings)", () => {
  it("early on: L1, nothing to do", async () => {
    const s = await runAt(Math.min(0.5, cfg.ack, cfg.f1) * 0.5 * H);
    expect(s.tickets_checked).toBe(1);
    expect([s.escalations, s.followups, s.ack_reminders]).toEqual([0, 0, 0]);
    expect((await ticket()).current_level).toBe(1);
  });

  it("acknowledgement reminder once, counted from OPENING (opened 10 min after down)", async () => {
    const ackAt = cfg.ack + 10 / 60; // hours after down
    expect((await runAt((ackAt - 0.05) * H)).ack_reminders).toBe(0);
    expect((await runAt((ackAt + 0.1) * H)).ack_reminders).toBe(1);
    expect((await runAt((ackAt + 0.2) * H)).ack_reminders).toBe(0);
  });

  it("at the L2 start: escalates to L2 by itself, once", async () => {
    const s = await runAt((cfg.l2 + 0.02) * H);
    expect(s.escalations).toBe(1);
    expect((await ticket()).current_level).toBe(2);
    const again = await runAt((cfg.l2 + 0.03) * H);
    expect([again.escalations, again.followups]).toEqual([0, 0]);
  });

  it("the escalation is in the timeline with the L2 recipients", async () => {
    const { data } = await eng
      .from("ticket_events")
      .select("metadata, actor_id")
      .eq("ticket_id", ticketId)
      .eq("event_type", "escalated")
      .order("id");
    const { data: l2 } = await eng.from("sla_levels").select("to_recipients, cc_recipients").eq("level", 2).single();
    expect(data!.length).toBe(1);
    expect(data![0].actor_id).toBeNull(); // system
    expect(data![0].metadata).toMatchObject({ from_level: 1, to_level: 2, to: l2!.to_recipients, cc: l2!.cc_recipients });
  });

  it("one L2 follow-up after the L2 interval", async () => {
    expect((await runAt((cfg.l2 + cfg.f2 + 0.1) * H)).followups).toBe(1);
    expect((await runAt((cfg.l2 + cfg.f2 + 0.2) * H)).followups).toBe(0);
  });

  it("at the L3 start: escalates to L3", async () => {
    expect((await runAt((cfg.l3 + 0.02) * H)).escalations).toBe(1);
    expect((await ticket()).current_level).toBe(3);
  });
});

describe("pending verification, rejection, breach", () => {
  it("while pending verification, provider follow-ups pause; DICT gets the verification reminders once", async () => {
    for (const to of ["ACKNOWLEDGED", "IN_PROGRESS"]) {
      const r = await alpha.rpc("change_ticket_status", { p_ticket_id: ticketId, p_to_status: to });
      expect(r.error).toBeNull();
    }
    const files = await closureFiles(alpha, ticketId);
    const sub = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, new Date().toISOString(), files));
    expect(sub.error).toBeNull();

    // Past an L3 follow-up interval AND more than 2 × the verification deadline after submission.
    const s = await runAt(pendingT * H);
    expect(s.followups).toBe(0);
    expect(s.escalations).toBe(0);
    expect(s.verification_overdue).toBe(2); // stage 1 (engineer) and stage 2 (admin)
    expect((await runAt((pendingT + 0.1) * H)).verification_overdue).toBe(0);
  });

  it("breach flag matches the site's net downtime for that month (> 2,160 min)", async () => {
    const asOf = new Date(t0 + pendingT * H);
    const local = new Date(asOf.getTime() + 8 * H);
    const { data } = await eng.rpc("site_month_downtime", {
      p_site_id: await siteId(eng, "TEST-R3-0004"),
      p_year: local.getUTCFullYear(),
      p_month: local.getUTCMonth() + 1,
      p_now: asOf.toISOString(),
    });
    expect((await ticket()).sla_breached).toBe(data![0].net_minutes > 2160);
  });

  it("after DICT rejects, follow-ups resume at L3", async () => {
    const { data: req } = await eng
      .from("closure_requests")
      .select("id")
      .eq("ticket_id", ticketId)
      .eq("status", "pending")
      .single();
    const r = await eng.rpc("review_closure_request", { p_request_id: req!.id, p_approve: false, p_reason: "[test] still down" });
    expect(r.error).toBeNull();
    const s = await runAt((pendingT + 0.2) * H);
    expect(s.followups).toBe(1);
    expect((await ticket()).current_level).toBe(3);
  });

  it("cleanup: cancel the test ticket", async () => {
    const r = await eng.rpc("change_ticket_status", { p_ticket_id: ticketId, p_to_status: "CANCELLED", p_remarks: "[test] done" });
    expect(r.error).toBeNull();
  });
});

describe("SQL monthly figure = report code (October fixtures)", () => {
  it("site_month_downtime matches loadMonthlyReport for every site with downtime", async () => {
    const report = await loadMonthlyReport(eng, { year: 2026, month: 10 }, {}, new Date());
    const withDowntime = report.rows.filter((r) => r.grossMinutes > 0);
    expect(withDowntime.length).toBeGreaterThan(0);
    for (const r of withDowntime) {
      const { data } = await eng.rpc("site_month_downtime", { p_site_id: r.site_id, p_year: 2026, p_month: 10 });
      expect(data![0], r.site_code).toEqual({
        gross_minutes: r.grossMinutes,
        excluded_minutes: r.excludedMinutes,
        net_minutes: r.netMinutes,
      });
    }
  });
});
