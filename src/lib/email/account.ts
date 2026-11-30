import "server-only";
/**
 * Account activation emails: "your account is ready, set your password with this link".
 *
 * Follows the SAME two safety switches as ticket emails (the lower one wins):
 *   app setting  Admin → Settings → Email (log / redirect / live)
 *   server       EMAIL_MODE in the environment (log / redirect / live)
 *   log      → nothing is sent; the link is returned so the admin can copy it
 *   redirect → sent only to the test address (the link inside still belongs to the real person)
 *   live     → sent to the person
 * Every attempt is written to the email log, with the link itself removed (it is a one-time login).
 */
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { makePasswordLink } from "@/lib/users";
import { serverEmailMode, type ServerEmailMode } from "./dispatch";
import { createSmtpTransport, smtpConfigFromEnv } from "./transport";

const RANK: Record<ServerEmailMode, number> = { log: 0, redirect: 1, live: 2 };
const SITE = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export type ActivationResult = {
  email: string;
  /** emailed = sent to the person; redirected = sent to the test address; link_only = not sent, copy the link */
  outcome: "emailed" | "redirected" | "link_only" | "failed";
  link?: string;
  note?: string;
};

export type Recipient = { email: string; fullName: string; role: string; company?: string | null };

async function appEmailMode(): Promise<{ mode: ServerEmailMode; testAddress: string }> {
  const { data } = await getSupabaseAdmin()
    .from("settings")
    .select("key, value")
    .in("key", ["email_mode", "email_test_address"]);
  const get = (k: string) => String(data?.find((r) => r.key === k)?.value ?? "").trim();
  const m = get("email_mode").toLowerCase();
  return { mode: m === "redirect" || m === "live" ? m : "log", testAddress: get("email_test_address").toLowerCase() };
}

/** The mode that actually applies right now (lower of app setting and server switch). */
export async function effectiveAccountEmailMode() {
  const app = await appEmailMode();
  const server = serverEmailMode();
  const mode = RANK[app.mode] <= RANK[server] ? app.mode : server;
  return { mode, testAddress: app.testAddress, smtp: smtpConfigFromEnv() !== null };
}

export function activationEmail(r: Recipient, link: string): { subject: string; text: string } {
  const site = SITE();
  const isProvider = r.role === "provider";
  const lines = [
    `Good day${r.fullName ? `, ${r.fullName}` : ""}.`,
    "",
    "An account was created for you in the DICT Region 3 - NOC Monitoring Ticketing System (Free Wi-Fi)" +
      (r.company ? ` for ${r.company}.` : "."),
    "",
    "STEP 1 — Set your password (this link works ONCE and expires in 24 hours):",
    link,
    "",
    "STEP 2 — From then on, sign in here with this email address and your password:",
    `${site}/login`,
    `Your login email: ${r.email}`,
    "",
  ];
  if (isProvider) {
    lines.push(
      "WHAT TO DO WHEN A SITE GOES DOWN",
      "You will receive an email for each ticket of your company. Open the ticket link, then:",
      "  1. Acknowledge — as soon as possible (a reminder is sent after 2 hours).",
      "  2. Start work, and post updates with Add a comment.",
      "  3. When the site is back online: Request closure (restored). This form is your Incident Report:",
      "     restored time, problem found, cause, action taken, the beneficiary who confirmed the Wi-Fi works,",
      "     signed beneficiary confirmation, and at least 2 site photos. Then Submit for DICT verification.",
      "  4. DICT approves (ticket closed) or rejects with a reason (the site is still down; fix and request again).",
      "Time outside your control may be excluded: open the ticket and use Request an exclusion, with proof.",
      "Unresolved tickets escalate automatically: L1 NOC → L2 Account Manager → L3 Management.",
      "",
    );
  }
  lines.push(
    "If the link has expired, reply to the DICT R3 Free Wi-Fi team and ask for a new password link.",
    "Please do not share this email: the link signs in to your account.",
    "",
    "DICT Region III · Free Public Internet Access Program",
  );
  return { subject: "Your DICT Region 3 - NOC Monitoring Ticketing account — set your password", text: lines.join("\n") };
}

/** Make a fresh one-time link for each person and email it (or hand it back, in log mode). Never throws. */
export async function sendActivationEmails(people: Recipient[]): Promise<ActivationResult[]> {
  const out: ActivationResult[] = [];
  if (people.length === 0) return out;
  const { mode, testAddress } = await effectiveAccountEmailMode();
  const cfg = smtpConfigFromEnv();
  const transport = cfg ? createSmtpTransport(cfg) : null;
  const admin = getSupabaseAdmin();

  for (const p of people) {
    const email = p.email.toLowerCase();
    let link: string;
    try {
      link = await makePasswordLink(email);
    } catch (e) {
      out.push({ email, outcome: "failed", note: `Could not make the link: ${(e as Error).message}` });
      continue;
    }
    const msg = activationEmail({ ...p, email }, link);

    let result: ActivationResult;
    let to: string[] = [];
    if (mode === "log") {
      result = { email, outcome: "link_only", link, note: "Email is in log mode: copy the link and send it yourself." };
    } else if (!transport) {
      result = { email, outcome: "link_only", link, note: "SMTP is not set up on this server: copy the link and send it yourself." };
    } else if (mode === "redirect" && !testAddress) {
      result = { email, outcome: "link_only", link, note: "Redirect mode but no test address is set: copy the link." };
    } else {
      to = mode === "redirect" ? [testAddress] : [email];
      try {
        await transport.send({
          to,
          cc: [],
          subject: mode === "redirect" ? `[TEST for ${email}] ${msg.subject}` : msg.subject,
          text: msg.text,
        });
        result =
          mode === "redirect"
            ? { email, outcome: "redirected", link, note: `Redirect mode: sent to the test address ${testAddress}, not to the person.` }
            : { email, outcome: "emailed" };
      } catch (e) {
        result = { email, outcome: "failed", link, note: `Sending failed: ${(e as Error).message}. Copy the link instead.` };
      }
    }

    const status = { emailed: "sent", redirected: "sent", link_only: "logged", failed: "failed" }[result.outcome];
    await admin.from("email_log").insert({
      ticket_id: null,
      event: "account_activation",
      to_addresses: to,
      cc_addresses: [],
      intended_to: [email],
      intended_cc: [],
      missing_recipients: [],
      subject: msg.subject,
      body: msg.text.replace(link, "[one-time set-password link — not stored]"),
      mode,
      status,
      error: result.outcome === "failed" ? (result.note ?? null) : null,
      sent_at: status === "sent" ? new Date().toISOString() : null,
    });
    out.push(result);
  }
  return out;
}
