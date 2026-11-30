import "server-only";
/** Account helpers for admin pages. Use the SECRET-key client: callers must check the admin role first. */
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type NewAccount = {
  fullName: string;
  email: string;
  role: string;
  providerId?: string | null;
  province?: string | null;
};

/** Create a login + profile (no password yet, no email sent). Removes the login again if the profile fails. */
export async function createAccount(a: NewAccount): Promise<{ id: string } | { error: string }> {
  const admin = getSupabaseAdmin();
  const email = a.email.trim().toLowerCase();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: a.fullName },
  });
  if (createError || !created.user) {
    const msg = createError?.message ?? "Could not create the account.";
    return { error: /already/i.test(msg) ? "An account with this email already exists." : msg };
  }
  const { error: profileError } = await admin.from("profiles").insert({
    id: created.user.id,
    full_name: a.fullName,
    email,
    role: a.role,
    provider_id: a.role === "provider" ? (a.providerId ?? null) : null,
    province: a.role === "provider" ? null : a.province || null,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: profileError.message };
  }
  return { id: created.user.id };
}

/**
 * Ids of accounts that have never signed in, i.e. the person never used their set-password link.
 * (Using the link signs them in, so "never signed in" = "not activated yet".)
 */
export async function notActivatedIds(): Promise<Set<string>> {
  const admin = getSupabaseAdmin();
  const ids = new Set<string>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    for (const u of data.users) if (!u.last_sign_in_at) ids.add(u.id);
    if (data.users.length < 1000) break;
  }
  return ids;
}
