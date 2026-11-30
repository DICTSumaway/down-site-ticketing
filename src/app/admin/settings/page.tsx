import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { loadBands } from "@/lib/reports/load";
import type { SlaLevel } from "@/lib/sla";
import { createSupabaseServer } from "@/lib/supabase/server";
import { listProvinces } from "@/lib/tickets/queries";
import { formatManila } from "@/lib/time";
import { serverEmailStatus } from "@/lib/email/server";
import { BandsForm, EmailSettingsForm, LevelForm, RunNowButton, SettingsForm } from "./Forms";

export const instant = false;

type Run = {
  id: number;
  ran_at: string;
  triggered_by: string;
  tickets_checked: number;
  escalations: number;
  followups: number;
  ack_reminders: number;
  verification_overdue: number;
  breaches_flagged: number;
  duration_ms: number | null;
};

export default async function SettingsPage() {
  await requireRole(["dict_admin"]);
  const supabase = await createSupabaseServer();
  const [levelsRes, settingsRes, runsRes, statusRes, bands, provinces] = await Promise.all([
    supabase.from("sla_levels").select("*").order("level"),
    supabase.from("settings").select("key, value"),
    supabase.from("scheduler_runs").select("*").neq("triggered_by", "test").order("ran_at", { ascending: false }).limit(12),
    supabase.rpc("scheduler_status"),
    loadBands(supabase),
    listProvinces(),
  ]);
  const levels = ((levelsRes.data ?? []) as SlaLevel[]).map((l) => ({
    ...l,
    trigger_hours: Number(l.trigger_hours),
    followup_interval_hours: Number(l.followup_interval_hours),
  }));
  const s = new Map((settingsRes.data ?? []).map((r) => [r.key as string, r.value as unknown]));
  const runs = (runsRes.data ?? []) as Run[];
  const status = (statusRes.data ?? {}) as { schedule?: string | null; active?: boolean };
  const emailServer = serverEmailStatus();

  return (
    <div className="space-y-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <div className="page-top">
        <span className="badge">FPIAP · DICT REGION 3</span>
        <h1>Settings</h1>
        <p>
          Escalation levels, reminders and service credit bands (SPEC Sections 3A and 4). Changes apply from the next
          scheduler run. Each escalation and reminder also creates an email (see Email below and the Email log).
        </p>
      </div>

      <section className="card space-y-3">
        <div>
          <h2 className="card-title">Scheduler</h2>
          <div className="card-sub">
            Runs by itself{" "}
            {status.active ? (
              <span className="pill p-ok">✓ active · every 15 minutes ({status.schedule})</span>
            ) : (
              <span className="pill p-bad">▲ not scheduled</span>
            )}
            . It escalates levels, records follow-ups and reminders, and flags SLA breaches. It never repeats an
            action.
          </div>
        </div>
        <RunNowButton />
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Ran at</th>
                <th>By</th>
                <th className="text-right">Tickets</th>
                <th className="text-right">Escalations</th>
                <th className="text-right">Follow-ups</th>
                <th className="text-right">Ack reminders</th>
                <th className="text-right">Verification</th>
                <th className="text-right">Breaches</th>
                <th className="text-right">ms</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-muted">
                    No runs yet. The first automatic run happens at the next quarter hour.
                  </td>
                </tr>
              )}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{formatManila(r.ran_at)}</td>
                  <td>{r.triggered_by === "cron" ? "Automatic" : "Run now"}</td>
                  <td className="text-right">{r.tickets_checked}</td>
                  <td className="text-right">{r.escalations}</td>
                  <td className="text-right">{r.followups}</td>
                  <td className="text-right">{r.ack_reminders}</td>
                  <td className="text-right">{r.verification_overdue}</td>
                  <td className="text-right">{r.breaches_flagged}</td>
                  <td className="text-right">{r.duration_ms ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card space-y-3">
        <div>
          <h2 className="card-title">Email</h2>
          <div className="card-sub">
            Every email is recorded in the Email log. Whether it is actually sent depends on this mode AND the
            server switch. See the Email log page for the full picture.
          </div>
        </div>
        <EmailSettingsForm
          mode={String(s.get("email_mode") ?? "log")}
          testAddress={String(s.get("email_test_address") ?? "")}
          baseUrl={String(s.get("app_base_url") ?? "http://localhost:3000")}
          serverMode={emailServer.serverMode}
          smtpConfigured={emailServer.smtpConfigured}
        />
      </section>

      <section className="card space-y-3">
        <div>
          <h2 className="card-title">Escalation levels</h2>
          <div className="card-sub">
            A ticket moves up a level when the time since &quot;down since&quot; reaches the level&apos;s start. For a quick
            test, use short values such as L2 = 0.25 h and L3 = 0.5 h, then put them back.
          </div>
        </div>
        {levels.map((l) => (
          <LevelForm key={l.level} level={l} />
        ))}
      </section>

      <section className="card space-y-3">
        <div>
          <h2 className="card-title">Reminders and recipients</h2>
          <div className="card-sub">Used by the scheduler and, from Phase 6, by the email module.</div>
        </div>
        <SettingsForm
          ackHours={Number(s.get("ack_reminder_hours") ?? 2)}
          verificationHours={Number(s.get("verification_deadline_hours") ?? 24)}
          todChiefEmail={String(s.get("tod_chief_email") ?? "")}
          provincialEmails={(s.get("provincial_engineer_emails") as Record<string, string>) ?? {}}
          provinces={provinces}
        />
      </section>

      <section className="card space-y-3">
        <div>
          <h2 className="card-title">Service credit bands</h2>
          <div className="card-sub">
            Per site, per month (SPEC 3A). Bands must start at 0, follow each other with no gaps (next &quot;from&quot; =
            previous &quot;to&quot; + 1) and end with &quot;and above&quot;. The Reports page uses these values.
          </div>
        </div>
        <BandsForm bands={bands} />
      </section>
    </div>
  );
}
