"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/tickets/queries";
import { isRole } from "@/lib/tickets/rules";
import { makePasswordLink } from "@/lib/users";

// These actions use the ADMIN (secret key) client, so the first thing each one does is
// confirm that the person calling it is an active dict_admin.

export type UserActionState = { error?: string; link?: string; forEmail?: string; message?: string };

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

  const admin = getSupabaseAdmin();

  // 1. Create the login account (email marked as confirmed; no email is sent; no password yet).
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createError || !created.user) {
    const msg = createError?.message ?? "Could not create the account.";
    return { error: /already/i.test(msg) ? "An account with this email already exists." : msg };
  }

  // 2. Create the profile (role and company). If this fails, remove the half-made account.
  const { error: profileError } = await admin.from("profiles").insert({
    id: created.user.id,
    full_name: fullName,
    email,
    role,
    provider_id: role === "provider" ? providerId : null,
    province: province || null,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: profileError.message };
  }

  // 3. One-time "set your password" link for the admin to send.
  try {
    const link = await makePasswordLink(email);
    revalidatePath("/admin/users");
    return { link, forEmail: email, message: `Account created for ${fullName}.` };
  } catch (e) {
    revalidatePath("/admin/users");
    return { error: `Account created, but the link failed: ${(e as Error).message}. Use "New password link".` };
  }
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
