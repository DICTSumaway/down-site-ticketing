"use client";

import { useActionState, useState } from "react";
import type { Band } from "@/lib/reports/monthly";
import { RECIPIENTS, RECIPIENT_LABELS, type SlaLevel } from "@/lib/sla";
import {
  runSchedulerNowAction,
  updateBandsAction,
  updateLevelAction,
  updateEmailSettingsAction,
  updateSettingsAction,
  type SettingsState,
} from "./actions";

function Result({ state }: { state: SettingsState }) {
  if (state.error)
    return (
      <p role="alert" className="alert-error m-0">
        {state.error}
      </p>
    );
  if (state.ok) return <p className="m-0 text-sm font-semibold text-ok">✓ {state.ok}</p>;
  return null;
}

export function LevelForm({ level }: { level: SlaLevel }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(updateLevelAction, {});
  return (
    <form action={action} className="space-y-3 rounded-[10px] border border-line bg-white p-4">
      <input type="hidden" name="level" value={level.level} />
      <div className="flex flex-wrap items-end gap-4">
        <b className="font-display text-xl text-navy">L{level.level}</b>
        <label className="flex flex-col gap-1">
          <span className="field-label">Starts at (hours since down)</span>
          <input
            name="trigger_hours"
            type="number"
            step="0.01"
            min="0"
            defaultValue={level.trigger_hours}
            readOnly={level.level === 1}
            className="input w-40"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">Follow-up every (hours)</span>
          <input
            name="followup_interval_hours"
            type="number"
            step="0.01"
            min="0.01"
            defaultValue={level.followup_interval_hours}
            className="input w-40"
          />
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {(["to", "cc"] as const).map((kind) => (
          <fieldset key={kind} className="m-0 rounded-md border border-line p-2.5">
            <legend className="field-label px-1">{kind === "to" ? "Email To" : "Email CC"}</legend>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {RECIPIENTS.map((r) => (
                <label key={r} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name={kind}
                    value={r}
                    defaultChecked={(kind === "to" ? level.to_recipients : level.cc_recipients).includes(r)}
                  />
                  {RECIPIENT_LABELS[r]}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="btn btn-primary">
          {pending ? "Saving…" : `Save L${level.level}`}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function SettingsForm({
  ackHours,
  verificationHours,
  todChiefEmail,
  provincialEmails,
  provinces,
}: {
  ackHours: number;
  verificationHours: number;
  todChiefEmail: string;
  provincialEmails: Record<string, string>;
  provinces: string[];
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(updateSettingsAction, {});
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="field-label">Acknowledgement reminder after (hours)</span>
          <input name="ack_reminder_hours" type="number" step="0.01" min="0.01" defaultValue={ackHours} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">DICT verification deadline (hours)</span>
          <input name="verification_deadline_hours" type="number" step="0.01" min="0.01" defaultValue={verificationHours} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">TOD Chief email (CC at L3)</span>
          <input name="tod_chief_email" type="email" defaultValue={todChiefEmail} className="input" />
        </label>
      </div>
      <fieldset className="m-0 rounded-md border border-line p-3">
        <legend className="field-label px-1">Provincial engineer email per province (CC from L2)</legend>
        <div className="grid gap-3 md:grid-cols-3">
          {provinces.map((p) => (
            <label key={p} className="flex flex-col gap-1">
              <span className="text-sm">{p}</span>
              <input name={`prov:${p}`} type="email" defaultValue={provincialEmails[p] ?? ""} className="input" />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="btn btn-primary">
          {pending ? "Saving…" : "Save settings"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function BandsForm({ bands }: { bands: Band[] }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(updateBandsAction, {});
  const [rows, setRows] = useState(bands.length);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="count" value={rows} />
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>From (min)</th>
              <th>To (min, empty = and above)</th>
              <th>Monthly availability label</th>
              <th>Service credit %</th>
              <th>Extension days</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }).map((_, i) => {
              const b = bands[i];
              return (
                <tr key={i}>
                  <td>
                    <input name={`from_${i}`} type="number" min="0" defaultValue={b?.downtime_from_min ?? ""} className="input w-28" />
                  </td>
                  <td>
                    <input name={`to_${i}`} type="number" min="0" defaultValue={b?.downtime_to_min ?? ""} className="input w-28" />
                  </td>
                  <td>
                    <input name={`label_${i}`} defaultValue={b?.availability_label ?? ""} className="input w-40" />
                  </td>
                  <td>
                    <input name={`credit_${i}`} type="number" step="0.01" min="0" max="100" defaultValue={b?.credit_percent ?? ""} className="input w-24" />
                  </td>
                  <td>
                    <input name={`days_${i}`} type="number" min="0" defaultValue={b?.extension_days ?? ""} className="input w-24" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="btn btn-primary">
          {pending ? "Saving…" : "Save bands"}
        </button>
        <button type="button" className="btn btn-outline" onClick={() => setRows(rows + 1)}>
          + Add band
        </button>
        {rows > 2 && (
          <button type="button" className="btn btn-ghost" onClick={() => setRows(rows - 1)}>
            Remove last
          </button>
        )}
        <Result state={state} />
      </div>
    </form>
  );
}

export function RunNowButton() {
  const [state, action, pending] = useActionState<SettingsState>(runSchedulerNowAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button disabled={pending} className="btn btn-outline">
        {pending ? "Running…" : "Run the scheduler now"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function EmailSettingsForm({
  mode,
  testAddress,
  baseUrl,
  serverMode,
  smtpConfigured,
}: {
  mode: string;
  testAddress: string;
  baseUrl: string;
  serverMode: string;
  smtpConfigured: boolean;
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(updateEmailSettingsAction, {});
  const [chosen, setChosen] = useState(mode);
  const options = [
    { v: "log", t: "Log only", d: "Record every email in the Email log; send nothing. Safe default." },
    { v: "redirect", t: "Redirect", d: "Send every email to the test address only (for testing real delivery)." },
    { v: "live", t: "Live", d: "Send to the real recipients (ISPs, engineers, TOD Chief)." },
  ];
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-2 md:grid-cols-3">
        {options.map((o) => (
          <label
            key={o.v}
            className={`flex cursor-pointer gap-2 rounded-[10px] border p-3 ${chosen === o.v ? "border-navy bg-soft" : "border-line bg-white"}`}
          >
            <input type="radio" name="email_mode" value={o.v} checked={chosen === o.v} onChange={() => setChosen(o.v)} />
            <span>
              <b className="font-display">{o.t}</b>
              <span className="block text-xs text-muted">{o.d}</span>
            </span>
          </label>
        ))}
      </div>
      {chosen === "live" && (
        <label className="flex items-center gap-2 rounded-md border-l-4 border-bad bg-bad/5 px-3 py-2 text-sm">
          <input type="checkbox" name="confirm_live" value="yes" />I understand real ISP and DICT addresses will receive email.
        </label>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="field-label">Test address (redirect mode)</span>
          <input name="email_test_address" type="email" defaultValue={testAddress} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="field-label">App address (for the link in emails)</span>
          <input name="app_base_url" type="url" defaultValue={baseUrl} className="input" />
        </label>
      </div>
      <p className="m-0 rounded-md bg-soft px-3 py-2 text-xs text-muted">
        Second safety switch: the server only sends if <b>EMAIL_MODE</b> in <code>.env.local</code> also allows it
        (now: <b>{serverMode}</b>) and the sending account is set up (now: <b>{smtpConfigured ? "yes" : "no"}</b>).
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="btn btn-primary">
          {pending ? "Saving…" : "Save email settings"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
