/**
 * Sends queued emails from email_log. Two safety switches must BOTH allow sending:
 *   1. the row's mode, set from Settings when the email was created (log / redirect / live), and
 *   2. the server's own EMAIL_MODE in .env.local (CLAUDE.md: stays "log" until Joshua changes it):
 *        log      → sends nothing
 *        redirect → sends only redirect-mode rows (they go to the test address only)
 *        live     → sends redirect and live rows
 * Takes a Supabase client created with the SECRET key (claim/mark functions are service-role only).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmailTransport } from "./transport";

export type ServerEmailMode = "log" | "redirect" | "live";

export function serverEmailMode(env: NodeJS.ProcessEnv = process.env): ServerEmailMode {
  const v = (env.EMAIL_MODE ?? "log").trim().toLowerCase();
  return v === "redirect" || v === "live" ? v : "log";
}

export function sendableModes(serverMode: ServerEmailMode): ("redirect" | "live")[] {
  if (serverMode === "live") return ["redirect", "live"];
  if (serverMode === "redirect") return ["redirect"];
  return [];
}

/**
 * One email conversation per ticket: the "ticket opened" email gets a fixed Message-ID, and every
 * later email for the same ticket says it replies to it (Gmail / Outlook then group them).
 */
export function threadHeaders(ticketId: string | null | undefined, event: string | undefined) {
  if (!ticketId) return {};
  const root = `<ticket-${ticketId}@down-site-ticketing.dict-r3>`;
  return event === "created" ? { messageId: root } : { inReplyTo: root, references: root };
}

export type DispatchResult = { serverMode: ServerEmailMode; attempted: number; sent: number; failed: number; note?: string };

type QueuedRow = {
  id: string;
  ticket_id?: string | null;
  event?: string;
  mode: "redirect" | "live";
  to_addresses: string[];
  cc_addresses: string[];
  subject: string;
  body: string;
  attachment_paths?: string[];
};

export async function dispatchQueued(opts: {
  admin: SupabaseClient;
  transport: EmailTransport | null;
  serverMode: ServerEmailMode;
  limit?: number;
}): Promise<DispatchResult> {
  const modes = sendableModes(opts.serverMode);
  const base = { serverMode: opts.serverMode, attempted: 0, sent: 0, failed: 0 };
  if (modes.length === 0) return { ...base, note: "EMAIL_MODE=log on this server: nothing is sent." };
  if (!opts.transport) return { ...base, note: "SMTP is not configured in .env.local: nothing is sent." };

  const { data, error } = await opts.admin.rpc("claim_queued_emails", { p_limit: opts.limit ?? 20, p_modes: modes });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as QueuedRow[];

  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    // Belt and braces: a redirect row must only ever go to its single test address.
    const to = r.to_addresses ?? [];
    const cc = r.mode === "redirect" ? [] : (r.cc_addresses ?? []);
    if (to.length === 0 || (r.mode === "redirect" && to.length !== 1)) {
      await opts.admin.rpc("mark_email_result", { p_id: r.id, p_ok: false, p_error: "Invalid recipients for this mode." });
      failed++;
      continue;
    }
    try {
      // Attach stored files (e.g. the Incident Management Report PDF); a missing file is skipped.
      const attachments = [];
      for (const path of r.attachment_paths ?? []) {
        const { data } = await opts.admin.storage.from("ticket-files").download(path);
        if (data) attachments.push({ filename: path.split("/").pop() ?? "attachment", content: new Uint8Array(await data.arrayBuffer()) });
      }
      const res = await opts.transport.send({ to, cc, subject: r.subject, text: r.body, attachments, ...threadHeaders(r.ticket_id, r.event) });
      await opts.admin.rpc("mark_email_result", { p_id: r.id, p_ok: true, p_message_id: res.messageId });
      sent++;
    } catch (e) {
      await opts.admin.rpc("mark_email_result", { p_id: r.id, p_ok: false, p_error: (e as Error).message });
      failed++;
    }
  }
  return { ...base, attempted: rows.length, sent, failed };
}
