"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { kickDispatch } from "@/lib/email/server";
import { createSupabaseServer } from "@/lib/supabase/server";

export type EmailActionState = { error?: string; ok?: string };

async function isAdmin() {
  return (await getSession())?.user?.role === "dict_admin";
}

export async function sendQueuedNowAction(): Promise<EmailActionState> {
  if (!(await isAdmin())) return { error: "Only the DICT admin can send emails." };
  const r = await kickDispatch();
  revalidatePath("/admin/email");
  if ("error" in r) return { error: r.error };
  if (r.note) return { ok: r.note };
  return { ok: `Tried ${r.attempted}: ${r.sent} sent, ${r.failed} failed (failed ones are retried up to 3 times).` };
}

export async function retryEmailAction(formData: FormData): Promise<void> {
  if (!(await isAdmin())) throw new Error("Only the DICT admin can retry emails.");
  const id = String(formData.get("id") ?? "");
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("retry_email", { p_id: id });
  if (error) throw new Error(error.message);
  revalidatePath("/admin/email");
}
