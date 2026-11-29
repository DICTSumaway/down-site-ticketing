import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { dispatchQueued, serverEmailMode, type DispatchResult } from "./dispatch";
import { createSmtpTransport, smtpConfigFromEnv } from "./transport";

/** Send whatever is queued (respecting both safety switches). Never throws. */
export async function kickDispatch(): Promise<DispatchResult | { error: string }> {
  try {
    const cfg = smtpConfigFromEnv();
    return await dispatchQueued({
      admin: getSupabaseAdmin(),
      transport: cfg ? createSmtpTransport(cfg) : null,
      serverMode: serverEmailMode(),
    });
  } catch (e) {
    console.error("[email] dispatch failed:", e);
    return { error: (e as Error).message };
  }
}

/** What the server-side switches say, for the Settings / Email log pages. */
export function serverEmailStatus() {
  const cfg = smtpConfigFromEnv();
  return {
    serverMode: serverEmailMode(),
    smtpConfigured: cfg !== null,
    from: cfg?.from ?? null,
  };
}
