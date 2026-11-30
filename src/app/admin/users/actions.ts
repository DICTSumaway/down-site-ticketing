"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/tickets/queries";
import { isRole } from "@/lib/tickets/rules";
import { makePasswordLink } from "@/lib/users";
import { sendActivationEmails, type ActivationResult } from "@/lib/email/account";
import { createAccount, notActivatedIds } from "@/lib/users-admin";

// These actions use the ADMIN (secret key) client, so the first thing each one does is
// confirm that the person calling it is an active dict_admin.

export type UserActionState = {
  error?: string;
  link?: string;
  forEmail?: string;
  message?: string;
  results?: ActivationResult[];
};

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v.trim() : "";
}

async function requireAdmin() {
  const session = await getSession();
  const user = session?.user;
  if (!user || user.role !== "dict_admin") throw new Error("Only the DICT admin can manage users.");
  return user;
}

export async function createUserAction(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  try {
    await requireAdmin();
  } catch (e) {
    return { error: (e as Error).message };
  }

  const fullName = text(formData, "full_name");
  const email = text(formData, "email").toLowerCase();
  const role = text(formData, "role");
  const providerId = text(formData, "provider_id");
  const province = text(formData, "province");

  if (!fullName) return { error: "Enter the person's full name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address." };
  if (!isRole(role)) return { error: "Choose a role." };
  if (role === "provider" && !isUuid(providerId)) return { error: "Choose the provider company." };

  const made = await createAccount({ fullName, email, role, providerId: role === "provider" ? providerId : null, province });
  if ("error" in made) return { error: made.error };
  revalidatePath("/admin/users");

  // Email the set-password link (follows the email switches), or just show it.
  if (formData.get("send_email") === "on") {
    const company = role === "provider" ? (await providerName(providerId)) : null;
    const results = await sendActivationEmails([{ email, fullName, role, company }]);
    return { message: `Account created for ${fullName}.`, results };
  }
  try {
    const link = await makePasswordLink(email);
    return { link, forEmail: email, message: `Account created for ${fullName}.` };
  } catch (e) {
    return { error: `Account created, but the link failed: ${(e as Error).message}. Use "New password link".` };
  }
}

async function providerName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data } = await getSupabaseAdmin().from("providers").select("name").eq("id", id).maybeSingle();
  return data?.name ?? null;
}

type ProfileForEmail = { id: string; email: string; full_name: string; role: string; provider: { name: string } | null };

async function emailProfiles(rows: ProfileForEmail[]) {
  return sendActivationEmails(
    rows.map((r) => ({ email: r.email, fullName: r.full_name, role: r.role, company: r.provider?.name ?? null })),
  );
}

/** Resend the activation email to ONE person who has not set a password / signed in yet. */
export async function resendActivationAction(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  try {
    await requireAdmin();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const id = text(formData, "user_id");
  if (!isUuid(id)) return { error: "Unknown user." };
  const { data, error } = await getSupabaseAdmin()
    .from("profiles")
    .select("id, email, full_name, role, active, provider:providers ( name )")
    .eq("id", id)
    .single();
  if (error || !data) return { error: error?.message ?? "Unknown user." };
  if (!data.active) return { error: "This user is deactivated. Reactivate first." };
  return { results: await emailProfiles([data as unknown as ProfileForEmail]) };
}

/** Resend the activation email to EVERY active user who has not signed in yet. */
export async function resendAllActivationAction(_prev: UserActionState, _formData: FormData): Promise<UserActionState> {
  try {
    await requireAdmin();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const pending = await notActivatedIds();
  if (pending.size === 0) return { message: "Everyone has already activated their account." };
  const { data, error } = await getSupabaseAdmin()
    .from("profiles")
    .select("id, email, full_name, role, provider:providers ( name )")
    .eq("active", true)
    .in("id", [...pending])
    .order("full_name");
  if (error) return { error: error.message };
  const rows = (data ?? []) as unknown as ProfileForEmail[];
  return { message: `${rows.length} activation email(s) processed.`, results: await emailProfiles(rows) };
}

export async function passwordLinkAction(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  try {
    await requireAdmin();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const email = text(formData, "email").toLowerCase();
  if (!email) return { error: "Missing email." };
  try {
    return { link: await makePasswordLink(email), forEmail: email };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function setActiveAction(formData: FormData): Promise<void> {
  const me = await requireAdmin();
  const userId = text(formData, "user_id");
  const active = text(formData, "active") === "true";
  if (!isUuid(userId)) throw new Error("Unknown user.");
  if (userId === me.id && !active) throw new Error("You cannot deactivate your own account.");

  const admin = getSupabaseAdmin();
  const { error } = await admin.from("profiles").update({ active }).eq("id", userId);
  if (error) throw new Error(error.message);
  // Also block/unblock sign-in itself.
  await admin.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
  revalidatePath("/admin/users");
}

/** Edit a user's name, role, company or province (admin only). */
export async function updateUserAction(_prev: { error?: string; ok?: string }, formData: FormData): Promise<{ error?: string; ok?: string }> {
  let me;
  try {
    me = await requireAdmin();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const id = text(formData, "id");
  const fullName = text(formData, "full_name");
  const role = text(formData, "role");
  const providerId = text(formData, "provider_id");
  const province = text(formData, "province");
  if (!isUuid(id)) return { error: "Unknown user." };
  if (!fullName) return { error: "Enter the full name." };
  if (!isRole(role)) return { error: "Choose a role." };
  if (role === "provider" && !isUuid(providerId)) return { error: "Choose the provider company." };
  if (id === me.id && role !== "dict_admin") return { error: "You cannot remove your own admin role." };

  const { error } = await getSupabaseAdmin()
    .from("profiles")
    .update({
      full_name: fullName,
      role,
      provider_id: role === "provider" ? providerId : null,
      province: role === "provider" ? null : province || null,
    })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/admin/users");
  return { ok: `${fullName} saved.` };
}

/**
 * Admin → Providers: create a provider login for every L1 / L2 / L3 email that has none yet,
 * then email each NEW person their set-password link (follows the email switches).
 */
export async function createProviderLoginsAction(_prev: UserActionState, _formData: FormData): Promise<UserActionState> {
  try {
    await requireAdmin();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const admin = getSupabaseAdmin();
  const [{ data: provs, error: pErr }, { data: profs, error: uErr }] = await Promise.all([
    admin.from("providers").select("id, name, noc_email, account_manager_email, management_email").eq("active", true).order("name"),
    admin.from("profiles").select("email"),
  ]);
  if (pErr || uErr) return { error: (pErr ?? uErr)!.message };
  const existing = new Set((profs ?? []).map((p) => String(p.email).toLowerCase()));

  const LEVELS = [
    ["noc_email", "L1 NOC"],
    ["account_manager_email", "L2 Account Manager"],
    ["management_email", "L3 Management"],
  ] as const;
  const wanted = new Map<string, { providerId: string; company: string; levels: string[] }>();
  const notes: string[] = [];
  for (const p of provs ?? []) {
    for (const [col, label] of LEVELS) {
      const email = String(p[col] ?? "").trim().toLowerCase();
      if (!email || existing.has(email)) continue;
      const prev = wanted.get(email);
      if (prev && prev.providerId !== p.id) {
        notes.push(`${email} is listed under two companies; skipped. Fix it in the provider list.`);
        wanted.delete(email);
        existing.add(email); // do not re-add for a third company
      } else if (prev) prev.levels.push(label);
      else wanted.set(email, { providerId: p.id, company: p.name, levels: [label] });
    }
  }
  if (wanted.size === 0) {
    return { message: notes.length ? notes.join(" ") : "Every provider email already has a login. Nothing to do." };
  }

  const created: { email: string; fullName: string; company: string }[] = [];
  const failed: ActivationResult[] = [];
  for (const [email, w] of wanted) {
    const fullName = `${w.company} (${w.levels.join(" + ")})`;
    const r = await createAccount({ fullName, email, role: "provider", providerId: w.providerId });
    if ("error" in r) failed.push({ email, outcome: "failed", note: `Account not created: ${r.error}` });
    else created.push({ email, fullName, company: w.company });
  }
  revalidatePath("/admin/users");
  const results = await sendActivationEmails(created.map((c) => ({ ...c, role: "provider" })));
  return {
    message: [`${created.length} provider login(s) created.`, ...notes].join(" "),
    results: [...results, ...failed],
  };
}
