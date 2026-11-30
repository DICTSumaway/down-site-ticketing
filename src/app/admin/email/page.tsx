import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { serverEmailStatus } from "@/lib/email/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { formatManila } from "@/lib/time";
import { retryEmailAction } from "./actions";
import { SendNowButton } from "./SendNowButton";

export const instant = false;

type Row = {
  id: string;
  ticket_id: string | null;
  event: string;
  to_addresses: string[];
  cc_addresses: string[];
  intended_to: string[];
  intended_cc: string[];
  missing_recipients: string[];
  subject: string;
  body: string;
  mode: string;
  status: string;
  error: string | null;
  attempts: number;
  created_at: string;
  sent_at: string | null;
  ticket: { ticket_no: string } | null;
};

const STATUS_PILL: Record<string, string> = {
  logged: "p-mut",
  queued: "p-violet",
  sending: "p-info",
  sent: "p-ok",
  failed: "p-bad",
  skipped: "p-warn",
};

const MODE_TEXT: Record<string, string> = {
  log: "log: record only, nothing is sent",
  redirect: "redirect: everything goes to the test address only",
  live: "live: real recipients",
};

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v || undefined;
}

export default async function EmailLogPage({ searchParams }: PageProps<"/admin/email">) {
  await requireRole(["dict_admin"]);
  const sp = await searchParams;
  const status = one(sp.status);
  const supabase = await createSupabaseServer();

  let q = supabase
    .from("email_log")
    .select(
      "id, ticket_id, event, to_addresses, cc_addresses, intended_to, intended_cc, missing_recipients, subject, body, mode, status, error, attempts, created_at, sent_at, ticket:tickets ( ticket_no )",
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (status) q = q.eq("status", status);

  const [{ data, error }, settingsRes] = await Promise.all([
    q.returns<Row[]>(),
    supabase.from("settings").select("key, value").in("key", ["email_mode", "email_test_address"]),
  ]);
  if (error) throw new Error(error.message);
  const s = new Map((settingsRes.data ?? []).map((r) => [r.key as string, String(r.value ?? "")]));
  const appMode = s.get("email_mode") ?? "log";
  const server = serverEmailStatus();
  const willSend =
    server.smtpConfigured &&
    ((server.serverMode === "redirect" && appMode === "redirect") ||
      (server.serverMode === "live" && (appMode === "redirect" || appMode === "live")));

  return (
    <div className="space-y-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <div className="page-top">
        <span className="badge">FPIAP · DICT REGION 3</span>
        <h1>Email log</h1>
        <p>Every email the system wants to send (SPEC Section 4), sent or not, with its recipients and full text.</p>
      </div>

      <section className="card space-y-3">
        <h2 className="card-title">Will anything be sent right now?</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="tile" style={{ "--accent": "var(--color-navy)" } as React.CSSProperties}>
            <div className="tile-label">1 · App setting (Settings page)</div>
            <div className="mt-1 font-display text-lg font-bold">{MODE_TEXT[appMode] ?? appMode}</div>
            {appMode === "redirect" && <div className="text-xs text-muted">Test address: {s.get("email_test_address") || "—"}</div>}
          </div>
          <div className="tile" style={{ "--accent": "var(--color-gold)" } as React.CSSProperties}>
            <div className="tile-label">2 · Server switch (EMAIL_MODE in .env.local)</div>
            <div className="mt-1 font-display text-lg font-bold">{server.serverMode}</div>
            <div className="text-xs text-muted">Only Joshua changes this file.</div>
          </div>
          <div className="tile" style={{ "--accent": server.smtpConfigured ? "var(--color-ok)" : "var(--color-bad)" } as React.CSSProperties}>
            <div className="tile-label">3 · Sending account (SMTP)</div>
            <div className="mt-1 font-display text-lg font-bold">{server.smtpConfigured ? `✓ ${server.from}` : "▲ not configured"}</div>
          </div>
        </div>
        <p className={`m-0 rounded-lg border-l-4 px-4 py-2.5 text-sm ${willSend ? "border-warn bg-warn/10" : "border-ok bg-ok/10"}`}>
          {willSend ? (
            <>
              <b>Emails WILL be sent</b> {appMode === "redirect" ? "to the test address only." : "to real recipients."}
            </>
          ) : (
            <>
              <b>Nothing will be sent.</b> Emails are only recorded here. Sending needs all three: app setting redirect/live,
              server switch allowing it, and the SMTP account.
            </>
          )}
        </p>
        <SendNowButton />
      </section>

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="card-title">Latest {data?.length ?? 0} emails</h2>
          <div className="flex flex-wrap gap-1.5 text-sm">
            {["", "logged", "queued", "sent", "failed", "skipped"].map((st) => (
              <Link
                key={st || "all"}
                href={st ? `/admin/email?status=${st}` : "/admin/email"}
                className={`pill ${status === st || (!status && !st) ? "p-info" : "p-mut"}`}
              >
                {st || "all"}
              </Link>
            ))}
          </div>
        </div>
        <div className="card-sub">Click a row to read the full email.</div>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {(data ?? []).map((r) => (
            <li key={r.id} className="rounded-[9px] border border-line bg-white">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <span className={`pill ${STATUS_PILL[r.status] ?? "p-mut"}`}>{r.status}</span>
                  <span className="pill p-mut">{r.mode}</span>
                  <span className="whitespace-nowrap text-muted">{formatManila(r.created_at)}</span>
                  <b className="font-display">{r.subject}</b>
                </summary>
                <div className="space-y-2 border-t border-line px-3 py-3 text-sm">
                  <div>
                    <b>To:</b> {r.to_addresses.join(", ") || "—"} {r.cc_addresses.length > 0 && <><b className="ml-2">CC:</b> {r.cc_addresses.join(", ")}</>}
                  </div>
                  {r.mode === "redirect" && (
                    <div className="text-muted">
                      Redirected. Real recipients would have been: To {r.intended_to.join(", ") || "—"}
                      {r.intended_cc.length > 0 && `; CC ${r.intended_cc.join(", ")}`}
                    </div>
                  )}
                  {r.missing_recipients.length > 0 && (
                    <div className="text-warn">No address configured for: {r.missing_recipients.join(", ")}</div>
                  )}
                  {r.error && <div className="alert-error">{r.error}</div>}
                  <div className="text-xs text-muted">
                    Attempts: {r.attempts} {r.sent_at && `· sent ${formatManila(r.sent_at)}`}
                    {r.ticket_id && (
                      <>
                        {" "}
                        ·{" "}
                        <Link href={`/tickets/${r.ticket_id}`} className="link">
                          {r.ticket?.ticket_no ?? "ticket"}
                        </Link>
                      </>
                    )}
                  </div>
                  <pre className="m-0 overflow-x-auto rounded-md bg-soft p-3 font-mono text-xs whitespace-pre-wrap">{r.body}</pre>
                  {r.status === "failed" && (
                    <form action={retryEmailAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="btn btn-outline !py-1 text-xs">Retry</button>
                    </form>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
