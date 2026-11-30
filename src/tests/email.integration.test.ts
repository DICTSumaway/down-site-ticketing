/**
 * Phase 6 "Done when":
 *  - all emails in SPEC Section 4 appear in email_log with correct recipients;
 *  - redirect mode delivers to the test address only.
 *
 * Runs in LOG mode for the recipient checks (nothing is sent), then switches the app setting to
 * redirect for a moment and uses a FAKE transport that only records what would be sent (no real
 * email ever leaves this test). Settings are restored afterwards.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dispatchQueued } from "@/lib/email/dispatch";
import type { EmailTransport, OutgoingEmail } from "@/lib/email/transport";
import { clearSite, closureAnswers, closureFiles, loadSlaConfig, signIn, siteId, type SlaConfig } from "./helpers";

const H = 3_600_000;
const NOC = "noc@alpha-telecom.example.com";
const AM = "am@alpha-telecom.example.com";
const MGMT = "mgmt@alpha-telecom.example.com";
const ENG = "engineer.test@example.com";
const PE = "pe.nueva-ecija@example.com"; // TEST-R3-0004 is in Nueva Ecija
const TOD = "tod.chief@example.com";
const REDIRECT_TO = "redirect.test@example.com";

let admin: SupabaseClient, eng: SupabaseClient, alpha: SupabaseClient;
let engId: string;
let ticketId: string;
let t0: number;
let cfg: SlaConfig;
const saved = new Map<string, unknown>();
const KEYS = ["provincial_engineer_emails", "tod_chief_email", "email_mode", "email_test_address"];

async function setSetting(key: string, value: unknown) {
  const { error } = await admin.from("settings").update({ value }).eq("key", key);
  if (error) throw error;
}

type Mail = {
  id: string;
  event: string;
  to_addresses: string[];
  cc_addresses: string[];
  intended_to: string[];
  intended_cc: string[];
  status: string;
  mode: string;
  body: string;
  subject: string;
};

async function mails(tid = ticketId): Promise<Mail[]> {
  const { data, error } = await admin.from("email_log").select("*").eq("ticket_id", tid).order("created_at");
  if (error) throw error;
  return data as Mail[];
}
async function lastMail(event: string, tid = ticketId): Promise<Mail> {
  const list = (await mails(tid)).filter((m) => m.event === event);
  expect(list.length, `email for ${event}`).toBeGreaterThan(0);
  return list.at(-1)!;
}
async function runAt(ms: number) {
  for (let i = 0; i < 10; i++) {
    const { data, error } = await admin.rpc("run_sla_scheduler_test", { p_ticket_id: ticketId, p_now: new Date(t0 + ms).toISOString() });
    if (error) throw error;
    if (!(data as { skipped?: boolean }).skipped) return;
    await new Promise((r) => setTimeout(r, 1500));
  }
}
const sorted = (a: string[]) => [...a].sort();
let ADMINS: string[] = [];
let FIXED: string[] = [];
/** Every email always CCs all DICT admins, the assigned engineer and the fixed list, after the rule's own CC, minus anyone in To. */
const cc = (to: string[], ...own: string[]) => [...new Set([...own, ...ADMINS, ENG, ...FIXED])].filter((x) => !to.includes(x));

beforeAll(async () => {
  admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  [eng, alpha] = await Promise.all([signIn("ENGINEER"), signIn("PROVIDER_ALPHA")]);
  engId = (await eng.auth.getUser()).data.user!.id;
  cfg = await loadSlaConfig(admin);
  const { data: adm } = await admin.from("profiles").select("email").eq("role", "dict_admin").eq("active", true);
  ADMINS = (adm ?? []).map((a) => a.email.toLowerCase()).sort();
  const { data: fx } = await admin.from("settings").select("value").eq("key", "email_always_cc").single();
  FIXED = ((fx?.value as string[]) ?? []).map((e) => e.toLowerCase());
  expect(FIXED).toEqual(["joshua.sumaway@dict.gov.ph", "freewifi.ro3@dict.gov.ph"]);

  const { data } = await admin.from("settings").select("key, value").in("key", KEYS);
  for (const r of data ?? []) saved.set(r.key, r.value);
  const prov = { ...((saved.get("provincial_engineer_emails") as Record<string, string>) ?? {}), "Nueva Ecija": PE };
  await setSetting("provincial_engineer_emails", prov);
  await setSetting("tod_chief_email", TOD);
  await setSetting("email_mode", "log");

  await clearSite(eng, "TEST-R3-0004");
  const down = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: t, error } = await eng.rpc("create_ticket", {
    p_site_id: await siteId(eng, "TEST-R3-0004"),
    p_issue_category: "no_internet",
    p_description: "[automated test] email recipients",
    p_down_since: down,
    p_assigned_engineer_id: engId,
  });
  if (error) throw error;
  ticketId = t.id;
  t0 = new Date(down).getTime();
}, 120_000);

afterAll(async () => {
  for (const k of KEYS) if (saved.has(k)) await setSetting(k, saved.get(k));
});

describe("SPEC Section 4: every email, with the right recipients (log mode)", () => {
  it("ticket opened → Provider NOC, CC assigned engineer + all admins; logged, not sent", async () => {
    const m = await lastMail("created");
    expect(m.to_addresses).toEqual([NOC]);
    expect(m.cc_addresses).toEqual(cc([NOC], ENG));
    expect(m.cc_addresses).toEqual(expect.arrayContaining([...ADMINS, ENG]));
    expect([m.mode, m.status]).toEqual(["log", "logged"]);
  });

  it("every email body has ticket no, site, location, down since, elapsed, level and the link", async () => {
    const m = await lastMail("created");
    const { data: t } = await admin.from("tickets").select("ticket_no").eq("id", ticketId).single();
    for (const s of [t!.ticket_no, "TEST-R3-0004", "Nueva Ecija", "Down since:", "Elapsed:", "Current level: L1", `/tickets/${ticketId}`]) {
      expect(m.body).toContain(s);
    }
    expect(m.subject).toContain(t!.ticket_no);
  });

  it("acknowledgement reminder → Provider NOC, CC admins + engineer", async () => {
    await runAt((cfg.ack + 10 / 60 + 0.1) * H);
    const m = await lastMail("ack_reminder");
    expect(m.to_addresses).toEqual([NOC]);
    expect(m.cc_addresses).toEqual(cc([NOC]));
  });

  it("escalated to L2 → account manager, CC engineer + provincial engineer", async () => {
    await runAt((cfg.l2 + 0.02) * H);
    const m = await lastMail("escalated");
    expect(m.to_addresses).toEqual([AM]);
    expect(m.cc_addresses).toEqual(cc([AM], ENG, PE));
    // one conversation per ticket: replies to the first email; what happened is the first line
    const opened = await lastMail("created");
    expect(m.subject).toBe(`Re: ${opened.subject}`);
    expect(m.body.startsWith(">> ESCALATED TO L2")).toBe(true);
  });

  it("L2 follow-up → same recipients as L2", async () => {
    await runAt((cfg.l2 + cfg.f2 + 0.1) * H);
    const m = await lastMail("followup");
    expect(m.to_addresses).toEqual([AM]);
    expect(m.cc_addresses).toEqual(cc([AM], ENG, PE));
  });

  it("escalated to L3 → management, CC engineer + provincial engineer + TOD Chief", async () => {
    await runAt((cfg.l3 + 0.02) * H);
    const m = await lastMail("escalated");
    expect(m.to_addresses).toEqual([MGMT]);
    expect(m.cc_addresses).toEqual(cc([MGMT], ENG, PE, TOD));
  });

  it("closure request submitted → assigned engineer", async () => {
    for (const to of ["ACKNOWLEDGED", "IN_PROGRESS"]) {
      await alpha.rpc("change_ticket_status", { p_ticket_id: ticketId, p_to_status: to });
    }
    const files = await closureFiles(alpha, ticketId);
    const r = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, new Date().toISOString(), files));
    expect(r.error).toBeNull();
    const m = await lastMail("closure_requested");
    expect(m.to_addresses).toEqual([ENG]);
    expect(m.cc_addresses).toEqual(cc([ENG]));
    expect(m.body).toContain("Restored at (as reported)");
  });

  it("verification overdue → engineer first, then all DICT admins (CC engineer)", async () => {
    await runAt(Math.max(cfg.l3 + cfg.f3 + 0.1, 2 * cfg.ver + 0.5) * H);
    const list = (await mails()).filter((m) => m.event === "verification_overdue");
    expect(list.length).toBe(2);
    expect(list[0].to_addresses).toEqual([ENG]);
    expect(list[0].cc_addresses).toEqual(cc([ENG]));
    const { data: admins } = await admin.from("profiles").select("email").eq("role", "dict_admin").eq("active", true);
    expect(sorted(list[1].to_addresses)).toEqual(sorted((admins ?? []).map((a) => a.email.toLowerCase())));
    expect(list[1].cc_addresses).toEqual(cc(list[1].to_addresses, ENG)); // admins are already in To
  });

  it("closure rejected → Provider NOC, CC engineer, with the reason", async () => {
    const { data: req } = await eng.from("closure_requests").select("id").eq("ticket_id", ticketId).eq("status", "pending").single();
    await eng.rpc("review_closure_request", { p_request_id: req!.id, p_approve: false, p_reason: "[test] still offline in NMS" });
    const m = await lastMail("closure_rejected");
    expect([m.to_addresses, m.cc_addresses]).toEqual([[NOC], cc([NOC], ENG)]);
    expect(m.body).toContain("[test] still offline in NMS");
  });

  it("closure approved → Provider NOC, CC engineer", async () => {
    const files = await closureFiles(alpha, ticketId);
    const { data: req } = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, new Date().toISOString(), files));
    await eng.rpc("review_closure_request", { p_request_id: req.id, p_approve: true });
    const m = await lastMail("closure_approved");
    expect([m.to_addresses, m.cc_addresses]).toEqual([[NOC], cc([NOC], ENG)]);
  });

  it("every email is also written to the ticket's event log", async () => {
    const { data: ev } = await admin.from("ticket_events").select("metadata").eq("ticket_id", ticketId).eq("event_type", "email");
    const logIds = new Set((await mails()).map((m) => m.id));
    const evIds = new Set((ev ?? []).map((e) => (e.metadata as { email_log_id: string }).email_log_id));
    expect(evIds).toEqual(logIds);
  });

  it("no provider address for the step → sent To the DICT people instead of skipped", async () => {
    const { data: bravo } = await admin.from("providers").select("id, noc_email").eq("short_code", "BNT").single();
    await admin.from("providers").update({ noc_email: null }).eq("id", bravo!.id);
    try {
      await clearSite(eng, "TEST-R3-0009");
      const { data: t, error } = await eng.rpc("create_ticket", {
        p_site_id: await siteId(eng, "TEST-R3-0009"),
        p_issue_category: "no_internet",
        p_description: "[automated test] no provider address",
        p_assigned_engineer_id: engId,
      });
      expect(error).toBeNull();
      const m = await lastMail("created", t.id);
      expect(m.status).toBe("logged");
      expect(m.to_addresses).toEqual(expect.arrayContaining([...ADMINS, ENG, ...FIXED]));
      expect(m.cc_addresses).toEqual([]);
      expect(m.body).toContain("went to DICT only");
      await clearSite(eng, "TEST-R3-0009");
    } finally {
      await admin.from("providers").update({ noc_email: bravo!.noc_email }).eq("id", bravo!.id);
    }
  });

  it("ticket cancelled → Provider NOC (+ AM/management once escalated), with the reason, same conversation", async () => {
    await clearSite(eng, "TEST-R3-0003");
    const { data: t, error } = await eng.rpc("create_ticket", {
      p_site_id: await siteId(eng, "TEST-R3-0003"),
      p_issue_category: "power",
      p_description: "[automated test] cancel email",
      p_assigned_engineer_id: engId,
    });
    expect(error).toBeNull();
    const r = await eng.rpc("change_ticket_status", { p_ticket_id: t.id, p_to_status: "CANCELLED", p_remarks: "[test] wrong site" });
    expect(r.error).toBeNull();
    const opened = await lastMail("created", t.id);
    const m = await lastMail("cancelled", t.id);
    expect(m.to_addresses).toEqual([NOC]);
    expect(m.cc_addresses).toEqual(cc([NOC], ENG));
    expect(m.subject).toBe(`Re: ${opened.subject}`);
    expect(m.body.startsWith(">> TICKET CANCELLED")).toBe(true);
    expect(m.body).toContain("[test] wrong site");
  });

  it("providers cannot read the email log", async () => {
    const { data } = await alpha.from("email_log").select("id").eq("ticket_id", ticketId);
    expect(data).toEqual([]);
  });
});

describe("redirect mode delivers to the test address only", () => {
  let redirectTicket: string;
  const captured: OutgoingEmail[] = [];
  const fake: EmailTransport = {
    async send(msg) {
      captured.push(msg);
      return { messageId: `fake-${captured.length}` };
    },
  };

  it("in redirect mode a new email is queued To the test address only, real recipients kept aside", async () => {
    // Leftovers from an interrupted earlier run would be sent by the dispatch steps below and
    // confuse the counts (TEST database only).
    await admin
      .from("email_log")
      .update({ status: "failed", error: "Stale queued row from an earlier automated test run" })
      .eq("status", "queued");
    await setSetting("email_test_address", REDIRECT_TO);
    await setSetting("email_mode", "redirect");
    await clearSite(eng, "TEST-R3-0005");
    const { data, error } = await eng.rpc("create_ticket", {
      p_site_id: await siteId(eng, "TEST-R3-0005"),
      p_issue_category: "power",
      p_description: "[automated test] redirect mode",
      p_assigned_engineer_id: engId,
    });
    expect(error).toBeNull();
    redirectTicket = data.id;
    await setSetting("email_mode", "log"); // back to safe immediately

    const m = await lastMail("created", redirectTicket);
    expect(m.mode).toBe("redirect");
    expect(m.status).toBe("queued");
    expect(m.to_addresses).toEqual([REDIRECT_TO]);
    expect(m.cc_addresses).toEqual([]);
    expect(m.intended_to).toEqual([NOC]);
    expect(m.intended_cc).toEqual(cc([NOC], ENG));
  });

  it("with the server switch on log, nothing is sent", async () => {
    const r = await dispatchQueued({ admin, transport: fake, serverMode: "log" });
    expect(r.attempted).toBe(0);
    expect(captured.length).toBe(0);
    expect((await lastMail("created", redirectTicket)).status).toBe("queued");
  });

  it("the 'created' email waits for the incident report PDF before it can be sent", async () => {
    const held = await dispatchQueued({ admin, transport: fake, serverMode: "redirect" });
    expect(captured.length).toBe(0);
    expect(held.sent).toBe(0);
    expect((await lastMail("created", redirectTicket)).status).toBe("queued");
    const { error } = await eng.rpc("release_email_attachments", {
      p_ticket_id: redirectTicket,
      p_event: "created",
      p_paths: [],
    });
    expect(error).toBeNull();
  });

  it("with the server switch on redirect, it is delivered to the test address only", async () => {
    const r = await dispatchQueued({ admin, transport: fake, serverMode: "redirect" });
    expect(r.sent).toBeGreaterThanOrEqual(1);
    expect(captured.length).toBeGreaterThanOrEqual(1);
    for (const msg of captured) {
      expect(msg.to).toEqual([REDIRECT_TO]);
      expect(msg.cc).toEqual([]);
    }
    const m = await lastMail("created", redirectTicket);
    expect(m.status).toBe("sent");
    const { data: ev } = await admin
      .from("ticket_events")
      .select("remarks")
      .eq("ticket_id", redirectTicket)
      .eq("event_type", "email")
      .like("remarks", "Email sent%");
    expect(ev!.length).toBe(1);
  });

  it("a live-mode email is never sent while the server switch is on redirect", async () => {
    await setSetting("email_mode", "live");
    await eng.rpc("change_ticket_status", { p_ticket_id: redirectTicket, p_to_status: "CANCELLED", p_remarks: "[test] done" });
    await clearSite(eng, "TEST-R3-0005");
    const { data } = await eng.rpc("create_ticket", {
      p_site_id: await siteId(eng, "TEST-R3-0005"),
      p_issue_category: "power",
      p_description: "[automated test] live mode must not send",
    });
    await setSetting("email_mode", "log");
    const before = captured.length;
    await dispatchQueued({ admin, transport: fake, serverMode: "redirect" });
    expect(captured.length).toBe(before);
    const m = await lastMail("created", data.id);
    expect([m.mode, m.status]).toEqual(["live", "queued"]);
    // Do not leave a live email queued (it would go to the fake example.com NOC if the server went live).
    await admin.from("email_log").update({ status: "skipped", error: "[test] never send" }).eq("id", m.id);
    await eng.rpc("change_ticket_status", { p_ticket_id: data.id, p_to_status: "CANCELLED", p_remarks: "[test] done" });
  });
});
