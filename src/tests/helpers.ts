/** Shared helpers for the live-database (integration) tests. */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
export const BUCKET = "ticket-files";

export function anonClient(): SupabaseClient {
  return createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function signIn(prefix: string): Promise<SupabaseClient> {
  const email = process.env[`TEST_${prefix}_EMAIL`];
  const password = process.env[`TEST_${prefix}_PASSWORD`];
  if (!email || !password) throw new Error(`Missing TEST_${prefix}_* in .env.test.local. Run: npm run test-users:seed`);
  const c = anonClient();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed for ${email}: ${error.message}`);
  return c;
}

export async function siteId(c: SupabaseClient, code: string): Promise<string> {
  const { data, error } = await c.from("sites").select("id").eq("site_code", code).single();
  if (error) throw error;
  return data.id;
}

/** As the engineer: cancel any active ticket left on this site by an interrupted run. */
export async function clearSite(eng: SupabaseClient, code: string): Promise<void> {
  const sid = await siteId(eng, code);
  const { data } = await eng.from("tickets").select("id").eq("site_id", sid).not("status", "in", "(CLOSED,CANCELLED)");
  for (const t of data ?? []) {
    await eng.rpc("change_ticket_status", {
      p_ticket_id: t.id,
      p_to_status: "CANCELLED",
      p_remarks: "Leftover from an interrupted automated test run",
    });
  }
}

/** As the engineer: the active ticket on a site, opening one if there is none. */
export async function ensureActiveTicket(eng: SupabaseClient, code: string): Promise<string> {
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
    p_description: "[automated test]",
  });
  if (error) throw error;
  return data.id;
}

// 1x1 PNG
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (ch) => ch.charCodeAt(0),
);

export type TestFile = { path: string; file_name: string; mime_type: string; size_bytes: number; kind: string };

/** Uploads a tiny PNG as this user under tickets/<ticketId>/. */
export async function uploadPng(c: SupabaseClient, ticketId: string, kind: string, name = "photo.png"): Promise<TestFile> {
  const path = `tickets/${ticketId}/${crypto.randomUUID()}/${name}`;
  const { error } = await c.storage.from(BUCKET).upload(path, new Blob([PNG], { type: "image/png" }), {
    contentType: "image/png",
  });
  if (error) throw new Error(`upload failed: ${error.message}`);
  return { path, file_name: name, mime_type: "image/png", size_bytes: PNG.length, kind };
}

/** Uploads the minimum files for a valid closure request (2 photos + beneficiary confirmation). */
export async function closureFiles(c: SupabaseClient, ticketId: string): Promise<TestFile[]> {
  return [
    await uploadPng(c, ticketId, "site_photo", "ap.png"),
    await uploadPng(c, ticketId, "site_photo", "speedtest.png"),
    await uploadPng(c, ticketId, "beneficiary_confirmation", "signed.png"),
  ];
}

export function closureAnswers(ticketId: string, restoredAt: string, files: TestFile[]) {
  return {
    p_ticket_id: ticketId,
    p_restored_at: restoredAt,
    p_problem_found: "[test] No internet, ONU LOS red",
    p_cause_of_outage: "[test] Fiber cut",
    p_action_taken: "[test] Spliced fiber",
    p_beneficiary_name: "[test] Juan Dela Cruz",
    p_beneficiary_position: "[test] School Principal",
    p_beneficiary_contact_no: "0917-000-0000",
    p_beneficiary_confirmed_at: restoredAt,
    p_files: files,
  };
}

export type SlaConfig = {
  l2: number; // hours
  l3: number;
  f1: number; // follow-up intervals (hours)
  f2: number;
  f3: number;
  ack: number;
  ver: number;
};

/** Current SLA levels and reminder hours (tests must not assume the defaults; the admin may change them). */
export async function loadSlaConfig(c: SupabaseClient): Promise<SlaConfig> {
  const [{ data: lv }, { data: st }] = await Promise.all([
    c.from("sla_levels").select("level, trigger_hours, followup_interval_hours").order("level"),
    c.from("settings").select("key, value").in("key", ["ack_reminder_hours", "verification_deadline_hours"]),
  ]);
  const L = (n: number) => lv!.find((x) => x.level === n)!;
  const S = (k: string, d: number) => Number(st?.find((x) => x.key === k)?.value ?? d);
  return {
    l2: Number(L(2).trigger_hours),
    l3: Number(L(3).trigger_hours),
    f1: Number(L(1).followup_interval_hours),
    f2: Number(L(2).followup_interval_hours),
    f3: Number(L(3).followup_interval_hours),
    ack: S("ack_reminder_hours", 2),
    ver: S("verification_deadline_hours", 24),
  };
}
