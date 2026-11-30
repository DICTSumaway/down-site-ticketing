"use server";

import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";

export type AuthState = { error?: string; ok?: boolean };

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v.trim() : "";
}

/** Only allow redirects inside this app (prevents being bounced to another website). */
function safeNext(next: string): string {
  return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = text(formData, "email").toLowerCase();
  const password = (formData.get("password") as string | null) ?? "";
  const next = safeNext(text(formData, "next") || "/dashboard");

  if (!email || !password) return { error: "Enter your email and password." };

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // Same message for every failure, so the form does not reveal which emails have accounts.
  if (error) return { error: "Wrong email or password, or the account is not set up yet." };

  redirect(next);
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServer();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function setPasswordAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const password = (formData.get("password") as string | null) ?? "";
  const confirm = (formData.get("confirm") as string | null) ?? "";

  if (password.length < 10) return { error: "Use at least 10 characters." };
  if (password !== confirm) return { error: "The two passwords do not match." };

  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return { error: "Your link has expired. Ask the admin for a new one." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };

  redirect("/tickets?welcome=1");
}

/** "Sign in with Google" (DICT accounts). Shown only when NEXT_PUBLIC_GOOGLE_LOGIN=on. */
export async function signInWithGoogleAction(): Promise<void> {
  const supabase = await createSupabaseServer();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${site}/auth/callback`,
      queryParams: { hd: process.env.GOOGLE_ALLOWED_DOMAIN ?? "dict.gov.ph", prompt: "select_account" },
    },
  });
  if (error || !data.url) redirect("/login?error=google");
  redirect(data.url);
}
