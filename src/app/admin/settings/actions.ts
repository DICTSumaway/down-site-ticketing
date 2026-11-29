"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { kickDispatch } from "@/lib/email/server";
import { isRecipient } from "@/lib/sla";
import { createSupabaseServer } from "@/lib/supabase/server";

// Each action runs as the signed-in user; the database functions refuse anyone but dict_admin.

export type SettingsState = { error?: string; ok?: string };

async function requireAdmin(): Promise<string | null> {
  const s = await getSession();
  return s?.user?.role === "dict_admin" ? null : "Only the DICT admin can change settings.";
}

function num(formData: FormData, name: string): number | null {
  const v = formData.get(name);
  if (typeof v !== "string" || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function updateLevelAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const denied = await requireAdmin();
  if (denied) return { error: denied };

  const level = num(formData, "level");
  const trigger = num(formData, "trigger_hours");
  const followup = num(formData, "followup_interval_hours");
  const to = formData.getAll("to").filter(isRecipient);
  const cc = formData.getAll("cc").filter(isRecipient);
  if (level === null || trigger === null || followup === null) return { error: "Enter numbers for the hours." };

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("update_sla_level", {
    p_level: level,
    p_trigger_hours: trigger,
    p_followup_hours: followup,
    p_to: to,
    p_cc: cc,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin/settings");
  return { ok: `L${level} saved.` };
}

export async function updateSettingsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const denied = await requireAdmin();
  if (denied) return { error: denied };

  const ack = num(formData, "ack_reminder_hours");
  const ver = num(formData, "verification_deadline_hours");
  const tod = String(formData.get("tod_chief_email") ?? "").trim();
  if (ack === null || ver === null) return { error: "Enter numbers for the hours." };

  const provincial: Record<string, string> = {};
  for (const [k, v] of formData.entries()) {
    if (k.startsWith("prov:") && typeof v === "string") provincial[k.slice(5)] = v.trim();
  }

  const supabase = await createSupabaseServer();
  const updates: [string, unknown][] = [
    ["ack_reminder_hours", ack],
    ["verification_deadline_hours", ver],
    ["tod_chief_email", tod],
    ["provincial_engineer_emails", provincial],
  ];
  for (const [key, value] of updates) {
    const { error } = await supabase.rpc("update_setting", { p_key: key, p_value: value });
    if (error) return { error: error.message };
  }
  revalidatePath("/admin/settings");
  return { ok: "Settings saved." };
}

export async function updateBandsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const denied = await requireAdmin();
  if (denied) return { error: denied };

  const count = num(formData, "count") ?? 0;
  const bands = [];
  for (let i = 0; i < count; i++) {
    const to = String(formData.get(`to_${i}`) ?? "").trim();
    bands.push({
      downtime_from_min: num(formData, `from_${i}`),
      downtime_to_min: to === "" ? null : Number(to),
      availability_label: String(formData.get(`label_${i}`) ?? ""),
      credit_percent: num(formData, `credit_${i}`),
      extension_days: num(formData, `days_${i}`),
    });
  }
  if (bands.some((b) => b.downtime_from_min === null || b.credit_percent === null || b.extension_days === null)) {
    return { error: "Every band needs from, credit % and extension days." };
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("update_service_credit_bands", { p_bands: bands });
  if (error) return { error: error.message };
  revalidatePath("/admin/settings");
  revalidatePath("/reports");
  return { ok: "Service credit bands saved." };
}

export async function runSchedulerNowAction(): Promise<SettingsState> {
  const denied = await requireAdmin();
  if (denied) return { error: denied };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("run_sla_scheduler_now");
  if (error) return { error: error.message };
  await kickDispatch(); // send any emails the run queued (if both switches allow)
  revalidatePath("/admin/settings");
  const d = data as Record<string, number | boolean>;
  if (d.skipped) return { ok: "Another run is in progress; try again in a minute." };
  return {
    ok: `Checked ${d.tickets_checked} active ticket(s): ${d.escalations} escalation(s), ${d.followups} follow-up(s), ${d.ack_reminders} acknowledgement reminder(s), ${d.verification_overdue} verification reminder(s), ${d.breaches_flagged} new breach flag(s).`,
  };
}

export async function updateEmailSettingsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const denied = await requireAdmin();
  if (denied) return { error: denied };

  const mode = String(formData.get("email_mode") ?? "log");
  const testAddress = String(formData.get("email_test_address") ?? "").trim();
  const baseUrl = String(formData.get("app_base_url") ?? "").trim().replace(/\/+$/, "");
  if (mode === "live" && formData.get("confirm_live") !== "yes") {
    return { error: 'Tick "I understand real ISP and DICT addresses will receive email" to switch to live.' };
  }

  const supabase = await createSupabaseServer();
  // Order matters: the test address must exist before redirect mode is accepted.
  for (const [key, value] of [
    ["email_test_address", testAddress],
    ["app_base_url", baseUrl],
    ["email_mode", mode],
  ] as const) {
    const { error } = await supabase.rpc("update_setting", { p_key: key, p_value: value });
    if (error) return { error: error.message };
  }
  revalidatePath("/admin/settings");
  revalidatePath("/admin/email");
  return { ok: `Email settings saved (mode: ${mode}).` };
}
