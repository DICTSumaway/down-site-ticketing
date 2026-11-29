/**
 * Phase 2 "Done when": a test provider user sees only their company's tickets and cannot approve.
 *
 * Runs against the real Supabase project as real signed-in TEST users (publishable key only,
 * exactly like the browser), so Row-Level Security and the database functions are what is tested.
 * Prerequisite: `npm run test-users:seed`. Run: `npm run test:rls`.
 *
 * Note: tickets cannot be deleted (append-only log), so each run leaves one closed TEST ticket
 * on site TEST-R3-0005, plus one long-lived open TEST ticket on TEST-R3-0006 (Bravo).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { closureAnswers, closureFiles } from "./helpers";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

function client(): SupabaseClient {
  return createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function signIn(prefix: string): Promise<SupabaseClient> {
  const email = process.env[`TEST_${prefix}_EMAIL`];
  const password = process.env[`TEST_${prefix}_PASSWORD`];
  if (!email || !password) throw new Error(`Missing TEST_${prefix}_* in .env.test.local. Run: npm run test-users:seed`);
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed for ${email}: ${error.message}`);
  return c;
}

async function siteId(c: SupabaseClient, code: string): Promise<string> {
  const { data, error } = await c.from("sites").select("id").eq("site_code", code).single();
  if (error) throw error;
  return data.id;
}

/** As the engineer: return the active ticket on a site, opening one if there is none. */
async function ensureActiveTicket(eng: SupabaseClient, code: string): Promise<string> {
  const sid = await siteId(eng, code);
  const { data: open } = await eng
    .from("tickets")
    .select("id")
    .eq("site_id", sid)
    .not("status", "in", "(CLOSED,CANCELLED)")
    .maybeSingle();
  if (open) return open.id;
  const { data, error } = await eng.rpc("create_ticket", {
    p_site_id: sid,
    p_issue_category: "no_internet",
    p_description: "[automated isolation test]",
  });
  if (error) throw error;
  return data.id;
}

let eng: SupabaseClient, viewer: SupabaseClient, alpha: SupabaseClient, bravo: SupabaseClient;
let alphaProviderId: string, bravoProviderId: string;
let alphaTicket: string, bravoTicket: string;
let alphaRequest: string;

beforeAll(async () => {
  [eng, viewer, alpha, bravo] = await Promise.all([
    signIn("ENGINEER"),
    signIn("VIEWER"),
    signIn("PROVIDER_ALPHA"),
    signIn("PROVIDER_BRAVO"),
  ]);
  const { data: provs } = await eng.from("providers").select("id, short_code");
  alphaProviderId = provs!.find((p) => p.short_code === "ATT")!.id;
  bravoProviderId = provs!.find((p) => p.short_code === "BNT")!.id;

  // Fresh Alpha ticket for this run (cancel a leftover from an interrupted run first).
  const alphaSite = await siteId(eng, "TEST-R3-0005");
  const { data: leftover } = await eng
    .from("tickets")
    .select("id")
    .eq("site_id", alphaSite)
    .not("status", "in", "(CLOSED,CANCELLED)")
    .maybeSingle();
  if (leftover) {
    await eng.rpc("change_ticket_status", {
      p_ticket_id: leftover.id,
      p_to_status: "CANCELLED",
      p_remarks: "Leftover from an interrupted automated test run",
    });
  }
  alphaTicket = await ensureActiveTicket(eng, "TEST-R3-0005");
  bravoTicket = await ensureActiveTicket(eng, "TEST-R3-0006");
});

describe("provider isolation (Row-Level Security)", () => {
  it("Alpha provider sees only Alpha tickets", async () => {
    const { data, error } = await alpha.from("tickets").select("id, provider_id");
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((t) => t.provider_id === alphaProviderId)).toBe(true);
  });

  it("Alpha provider cannot open a Bravo ticket, even by its exact id", async () => {
    const { data } = await alpha.from("tickets").select("id").eq("id", bravoTicket);
    expect(data).toEqual([]);
    const { data: events } = await alpha.from("ticket_events").select("id").eq("ticket_id", bravoTicket);
    expect(events).toEqual([]);
  });

  it("Alpha provider sees only its own sites, contracts and company", async () => {
    const [sites, contracts, providers] = await Promise.all([
      alpha.from("sites").select("provider_id"),
      alpha.from("contracts").select("provider_id"),
      alpha.from("providers").select("id"),
    ]);
    expect(sites.data!.length).toBeGreaterThan(0);
    expect(sites.data!.every((s) => s.provider_id === alphaProviderId)).toBe(true);
    expect(contracts.data!.every((c) => c.provider_id === alphaProviderId)).toBe(true);
    expect(providers.data).toEqual([{ id: alphaProviderId }]);
  });

  it("Bravo provider sees only Bravo tickets", async () => {
    const { data } = await bravo.from("tickets").select("provider_id");
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((t) => t.provider_id === bravoProviderId)).toBe(true);
  });

  it("Alpha provider cannot change or comment on a Bravo ticket", async () => {
    const r1 = await alpha.rpc("change_ticket_status", { p_ticket_id: bravoTicket, p_to_status: "ACKNOWLEDGED" });
    expect(r1.error?.message).toMatch(/not found/i);
    const r2 = await alpha.rpc("add_ticket_comment", { p_ticket_id: bravoTicket, p_comment: "hello" });
    expect(r2.error?.message).toMatch(/not found/i);
  });

  it("DICT engineer and viewer see both companies", async () => {
    for (const c of [eng, viewer]) {
      const { data } = await c.from("tickets").select("provider_id");
      const ids = new Set(data!.map((t) => t.provider_id));
      expect(ids.has(alphaProviderId)).toBe(true);
      expect(ids.has(bravoProviderId)).toBe(true);
    }
  });

  it("not signed in: sees nothing", async () => {
    const anon = client();
    const { data } = await anon.from("tickets").select("id");
    expect(data ?? []).toEqual([]);
  });

  it("nobody can write to tables directly", async () => {
    const { error } = await alpha.from("tickets").update({ status: "CLOSED" }).eq("id", alphaTicket);
    expect(error).not.toBeNull();
    const { error: e2 } = await eng.from("ticket_events").delete().eq("ticket_id", alphaTicket);
    expect(e2).not.toBeNull();
  });
});

describe("role rules", () => {
  it("provider cannot open tickets", async () => {
    const sid = await siteId(alpha, "TEST-R3-0004");
    const { error } = await alpha.rpc("create_ticket", { p_site_id: sid, p_issue_category: "power" });
    expect(error?.message).toMatch(/only dict engineers/i);
  });

  it("provider update on an OPEN ticket acknowledges it automatically", async () => {
    const { error } = await alpha.rpc("add_ticket_comment", {
      p_ticket_id: alphaTicket,
      p_comment: "[test] team dispatched",
    });
    expect(error).toBeNull();
    const { data } = await alpha.from("tickets").select("status").eq("id", alphaTicket).single();
    expect(data!.status).toBe("ACKNOWLEDGED");
  });

  it("provider can move own ticket to Pending verification, but CANNOT approve or cancel", async () => {
    const r = await alpha.rpc("change_ticket_status", { p_ticket_id: alphaTicket, p_to_status: "IN_PROGRESS" });
    expect(r.error).toBeNull();
    // Phase 3: Pending verification only through a complete closure request (incident report).
    const files = await closureFiles(alpha, alphaTicket);
    const sub = await alpha.rpc("submit_closure_request", closureAnswers(alphaTicket, new Date().toISOString(), files));
    expect(sub.error).toBeNull();
    alphaRequest = sub.data.id;
    const selfApprove = await alpha.rpc("review_closure_request", { p_request_id: alphaRequest, p_approve: true });
    expect(selfApprove.error?.message).toMatch(/not allowed/i);

    const approve = await alpha.rpc("change_ticket_status", { p_ticket_id: alphaTicket, p_to_status: "CLOSED" });
    expect(approve.error?.message).toMatch(/not allowed/i);
    const reject = await alpha.rpc("change_ticket_status", {
      p_ticket_id: alphaTicket,
      p_to_status: "IN_PROGRESS",
      p_remarks: "self-reject",
    });
    expect(reject.error?.message).toMatch(/not allowed/i);
    const cancel = await alpha.rpc("change_ticket_status", {
      p_ticket_id: alphaTicket,
      p_to_status: "CANCELLED",
      p_remarks: "x",
    });
    expect(cancel.error?.message).toMatch(/not allowed/i);

    const { data } = await alpha.from("tickets").select("status").eq("id", alphaTicket).single();
    expect(data!.status).toBe("PENDING_VERIFICATION");
  });

  it("viewer is read-only", async () => {
    const r = await viewer.rpc("change_ticket_status", { p_ticket_id: alphaTicket, p_to_status: "CLOSED" });
    expect(r.error?.message).toMatch(/not allowed/i);
    const c = await viewer.rpc("add_ticket_comment", { p_ticket_id: alphaTicket, p_comment: "hi" });
    expect(c.error?.message).toMatch(/not allowed/i);
  });

  it("DICT engineer can approve, and the timeline records the real people", async () => {
    const r = await eng.rpc("review_closure_request", { p_request_id: alphaRequest, p_approve: true });
    expect(r.error).toBeNull();
    const { data: all } = await eng
      .from("ticket_events")
      .select("event_type, actor_id, metadata")
      .eq("ticket_id", alphaTicket)
      .order("id");
    // People's actions only (email entries since Phase 6 are recorded by the system, actor = null).
    const events = all!.filter((e) => e.event_type !== "email");
    expect(events!.every((e) => e.actor_id !== null)).toBe(true);
    const labels = new Set(events!.map((e) => (e.metadata as { actor_label?: string }).actor_label));
    expect(labels.has("TEST Engineer")).toBe(true);
    expect(labels.has("TEST Alpha NOC")).toBe(true);
    expect(events!.at(-1)!.event_type).toBe("closure_approved");
  });
});
