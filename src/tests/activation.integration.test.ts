/**
 * Account activation emails, against the TEST database, in LOG mode (nothing is ever sent):
 *  - a new account counts as "not activated" until the person signs in;
 *  - the activation step hands back a one-time link instead of sending, and logs it
 *    in the email log WITHOUT the link itself.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createAccount, notActivatedIds } = await import("@/lib/users-admin");
const { sendActivationEmails } = await import("@/lib/email/account");

const EMAIL = `activation.test.${Date.now()}@example.com`;
let admin: SupabaseClient;
let userId = "";
let savedMode: unknown;

beforeAll(async () => {
  admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await admin.from("settings").select("value").eq("key", "email_mode").single();
  savedMode = data?.value;
  await admin.from("settings").update({ value: "log" }).eq("key", "email_mode");
});

afterAll(async () => {
  await admin.from("settings").update({ value: savedMode }).eq("key", "email_mode");
  if (userId) {
    await admin.from("profiles").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
  }
});

describe("account activation", () => {
  it("creates the account and it shows as not activated", async () => {
    const { data: prov } = await admin.from("providers").select("id").limit(1).single();
    const r = await createAccount({ fullName: "Activation Test", email: EMAIL, role: "provider", providerId: prov!.id });
    expect("id" in r).toBe(true);
    userId = (r as { id: string }).id;
    expect((await notActivatedIds()).has(userId)).toBe(true);
  });

  it("refuses a second account with the same email", async () => {
    const r = await createAccount({ fullName: "Dup", email: EMAIL, role: "viewer" });
    expect(r).toEqual({ error: "An account with this email already exists." });
  });

  it("log mode: returns the one-time link, sends nothing, logs the email without the link", async () => {
    const [res] = await sendActivationEmails([{ email: EMAIL, fullName: "Activation Test", role: "provider", company: "X" }]);
    expect(res.outcome).toBe("link_only");
    expect(res.link).toContain("/auth/confirm?token_hash=");
    const { data: log } = await admin
      .from("email_log")
      .select("event, to_addresses, intended_to, status, mode, body")
      .eq("event", "account_activation")
      .contains("intended_to", [EMAIL])
      .single();
    expect(log!.to_addresses).toEqual([]);
    expect(log!.status).toBe("logged");
    expect(log!.mode).toBe("log");
    expect(log!.body).not.toContain("token_hash");
    expect(log!.body).toContain("not stored");
  });
});
