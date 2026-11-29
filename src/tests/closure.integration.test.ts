/**
 * Phase 3 "Done when", on the real database as real signed-in TEST users:
 *  - the 32-hour example in SPEC.md Section 3 computes correctly;
 *  - a closure request cannot be submitted without the required answers, 2 site photos and
 *    the signed beneficiary confirmation;
 *  - an approved exclusion reduces downtime by exactly its minutes, a rejected one does not.
 * Also: providers cannot review; other companies cannot see or upload files.
 *
 * Leaves one closed TEST ticket on TEST-R3-0004 per run (tickets are append-only by design).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { computeDowntime } from "@/lib/tickets/downtime";
import {
  BUCKET,
  clearSite,
  closureAnswers,
  closureFiles,
  signIn,
  siteId,
  uploadPng,
} from "./helpers";

// SPEC 3 example. Manila = UTC+8: Mon 08:00 Manila = Mon 00:00 UTC.
const MON_0800 = "2026-11-23T00:00:00.000Z";
const MON_1400 = "2026-11-23T06:00:00.000Z";
const TUE_1600 = "2026-11-24T08:00:00.000Z";
// Exclusions inside the outage
const EX1 = { from: "2026-11-23T10:00:00.000Z", to: "2026-11-23T11:00:00.000Z" }; // 60 min → approved
const EX2 = { from: "2026-11-23T12:00:00.000Z", to: "2026-11-23T12:30:00.000Z" }; // 30 min → rejected

let eng: SupabaseClient, alpha: SupabaseClient, bravo: SupabaseClient;
let ticketId: string;
let firstRequestId: string;
let ex1Id: string, ex2Id: string;

beforeAll(async () => {
  [eng, alpha, bravo] = await Promise.all([signIn("ENGINEER"), signIn("PROVIDER_ALPHA"), signIn("PROVIDER_BRAVO")]);
  await clearSite(eng, "TEST-R3-0004");
  const { data, error } = await eng.rpc("create_ticket", {
    p_site_id: await siteId(eng, "TEST-R3-0004"),
    p_issue_category: "no_internet",
    p_description: "[automated test] SPEC 3 32-hour example",
    p_down_since: MON_0800,
  });
  if (error) throw error;
  ticketId = data.id;
  // Provider acknowledges and starts work.
  for (const to of ["ACKNOWLEDGED", "IN_PROGRESS"]) {
    const r = await alpha.rpc("change_ticket_status", { p_ticket_id: ticketId, p_to_status: to });
    if (r.error) throw r.error;
  }
});

describe("closure request requirements (SPEC 2A)", () => {
  it("the old shortcut is closed: status cannot jump to Pending verification without the form", async () => {
    const r = await alpha.rpc("change_ticket_status", { p_ticket_id: ticketId, p_to_status: "PENDING_VERIFICATION" });
    expect(r.error?.message).toMatch(/closure request form/i);
  });

  it("refuses a request with only 1 site photo", async () => {
    const files = [
      await uploadPng(alpha, ticketId, "site_photo"),
      await uploadPng(alpha, ticketId, "beneficiary_confirmation"),
    ];
    const r = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, MON_1400, files));
    expect(r.error?.message).toMatch(/at least 2 site photos/i);
  });

  it("refuses a request without the signed beneficiary confirmation", async () => {
    const files = [await uploadPng(alpha, ticketId, "site_photo"), await uploadPng(alpha, ticketId, "site_photo")];
    const r = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, MON_1400, files));
    expect(r.error?.message).toMatch(/beneficiary confirmation is required/i);
  });

  it("refuses a request with a missing answer", async () => {
    const files = await closureFiles(alpha, ticketId);
    const r = await alpha.rpc("submit_closure_request", { ...closureAnswers(ticketId, MON_1400, files), p_cause_of_outage: "  " });
    expect(r.error?.message).toMatch(/cause of outage is required/i);
  });

  it("refuses files that were never uploaded", async () => {
    const files = await closureFiles(alpha, ticketId);
    files[0] = { ...files[0], path: `tickets/${ticketId}/fake/not-there.png` };
    const r = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, MON_1400, files));
    expect(r.error?.message).toMatch(/uploaded file not found/i);
  });

  it("refuses restored_at before down_since", async () => {
    const files = await closureFiles(alpha, ticketId);
    const r = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, "2026-11-22T00:00:00Z", files));
    expect(r.error?.message).toMatch(/before the site went down/i);
  });

  it("a DICT engineer cannot submit on the provider's behalf", async () => {
    const r = await eng.rpc("submit_closure_request", closureAnswers(ticketId, MON_1400, []));
    expect(r.error?.message).toMatch(/only the provider/i);
  });

  it("accepts a complete request (Mon 14:00): ticket goes to Pending verification", async () => {
    const files = await closureFiles(alpha, ticketId);
    const { data, error } = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, MON_1400, files));
    expect(error).toBeNull();
    firstRequestId = data.id;
    const { data: t } = await alpha.from("tickets").select("status").eq("id", ticketId).single();
    expect(t!.status).toBe("PENDING_VERIFICATION");
    const { data: att } = await alpha.from("attachments").select("kind").eq("closure_request_id", firstRequestId);
    expect(att!.length).toBe(3);
  });
});

describe("exclusions (SPEC 3A)", () => {
  it("provider requests two exclusions with proof", async () => {
    for (const [ex, set] of [
      [EX1, (id: string) => (ex1Id = id)],
      [EX2, (id: string) => (ex2Id = id)],
    ] as const) {
      const proof = await uploadPng(alpha, ticketId, "exclusion_proof", "advisory.png");
      const { data, error } = await alpha.rpc("request_exclusion", {
        p_ticket_id: ticketId,
        p_exclusion_type: "power_interruption",
        p_excluded_from: ex.from,
        p_excluded_to: ex.to,
        p_remarks: "[test] Scheduled brownout",
        p_files: [proof],
      });
      expect(error).toBeNull();
      set(data.id);
    }
  });

  it("refuses an exclusion without proof, or overlapping another", async () => {
    const noProof = await alpha.rpc("request_exclusion", {
      p_ticket_id: ticketId,
      p_exclusion_type: "force_majeure",
      p_excluded_from: "2026-11-23T14:00:00Z",
      p_excluded_to: "2026-11-23T15:00:00Z",
      p_remarks: "x",
      p_files: [],
    });
    expect(noProof.error?.message).toMatch(/proof/i);
    const proof = await uploadPng(alpha, ticketId, "exclusion_proof");
    const overlap = await alpha.rpc("request_exclusion", {
      p_ticket_id: ticketId,
      p_exclusion_type: "force_majeure",
      p_excluded_from: "2026-11-23T10:30:00Z",
      p_excluded_to: "2026-11-23T10:45:00Z",
      p_remarks: "x",
      p_files: [proof],
    });
    expect(overlap.error?.message).toMatch(/overlaps/i);
  });

  it("provider cannot review exclusions; engineer approves #1 and rejects #2 (reason required)", async () => {
    const self = await alpha.rpc("review_exclusion", { p_exclusion_id: ex1Id, p_approve: true });
    expect(self.error?.message).toMatch(/not allowed/i);
    expect((await eng.rpc("review_exclusion", { p_exclusion_id: ex1Id, p_approve: true })).error).toBeNull();
    const noReason = await eng.rpc("review_exclusion", { p_exclusion_id: ex2Id, p_approve: false });
    expect(noReason.error?.message).toMatch(/reason is required/i);
    const rej = await eng.rpc("review_exclusion", { p_exclusion_id: ex2Id, p_approve: false, p_reason: "[test] No advisory" });
    expect(rej.error).toBeNull();
  });
});

describe("SPEC 3: reject, resubmit, approve = 32 hours", () => {
  it("provider cannot approve its own request", async () => {
    const r1 = await alpha.rpc("review_closure_request", { p_request_id: firstRequestId, p_approve: true });
    expect(r1.error?.message).toMatch(/not allowed/i);
    const r2 = await alpha.rpc("change_ticket_status", { p_ticket_id: ticketId, p_to_status: "CLOSED" });
    expect(r2.error?.message).toMatch(/not allowed/i);
  });

  it("DICT rejects (Tue 10:00, still down): back to In progress, request kept as evidence", async () => {
    const r = await eng.rpc("review_closure_request", {
      p_request_id: firstRequestId,
      p_approve: false,
      p_reason: "[test] Still down when checked",
    });
    expect(r.error).toBeNull();
    const { data: t } = await eng.from("tickets").select("status, restored_at").eq("id", ticketId).single();
    expect(t!.status).toBe("IN_PROGRESS");
    expect(t!.restored_at).toBeNull();
    const { data: req } = await eng.from("closure_requests").select("status, rejection_reason").eq("id", firstRequestId).single();
    expect(req).toEqual({ status: "rejected", rejection_reason: "[test] Still down when checked" });
  });

  it("provider resubmits (restored Tue 16:00) and DICT approves: downtime = 32 h; net = 32 h − 60 min", async () => {
    const files = await closureFiles(alpha, ticketId);
    const { data: req2, error } = await alpha.rpc("submit_closure_request", closureAnswers(ticketId, TUE_1600, files));
    expect(error).toBeNull();
    expect((await eng.rpc("review_closure_request", { p_request_id: req2.id, p_approve: true })).error).toBeNull();

    const { data: t } = await eng
      .from("tickets")
      .select("status, down_since, restored_at, downtime_minutes")
      .eq("id", ticketId)
      .single();
    expect(t!.status).toBe("CLOSED");
    expect(new Date(t!.restored_at).toISOString()).toBe(TUE_1600);
    expect(t!.downtime_minutes).toBe(32 * 60); // stored by the database

    const [{ data: closures }, { data: exclusions }] = await Promise.all([
      eng.from("closure_requests").select("restored_at, status").eq("ticket_id", ticketId),
      eng.from("downtime_exclusions").select("excluded_from, excluded_to, status").eq("ticket_id", ticketId),
    ]);
    const d = computeDowntime({ downSince: t!.down_since, closures: closures!, exclusions: exclusions!, now: new Date() });
    expect(d.grossMinutes).toBe(1920);
    expect(d.excludedMinutes).toBe(60); // approved 60-min exclusion only; the rejected 30 min does not count
    expect(d.netMinutes).toBe(1860);
  });
});

describe("file isolation (Storage RLS)", () => {
  it("another company cannot list attachment rows or download the files", async () => {
    const { data: rows } = await bravo.from("attachments").select("id").eq("ticket_id", ticketId);
    expect(rows).toEqual([]);
    const { data: one } = await eng.from("attachments").select("file_path").eq("ticket_id", ticketId).limit(1).single();
    const { error } = await bravo.storage.from(BUCKET).download(one!.file_path);
    expect(error).not.toBeNull();
  });

  it("another company cannot upload into this ticket's folder", async () => {
    await expect(uploadPng(bravo, ticketId, "site_photo")).rejects.toThrow(/upload failed/i);
  });
});
