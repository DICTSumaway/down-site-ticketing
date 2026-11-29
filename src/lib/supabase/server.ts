import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-side Supabase client using the SECRET key.
 * "server-only" makes the build fail if this file is ever imported into browser code,
 * so the key can never leak to the browser.
 *
 * Phase 1 only: there is no login yet, so the server acts on behalf of a dev user.
 * Phase 2 replaces this with per-user clients so Row-Level Security applies.
 */
let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) return client;

  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SECRET_KEY. Fill them in .env.local and restart `npm run dev`.",
    );
  }

  client = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Shown in the timeline as the person who did the action, until login exists (Phase 2). */
export const DEV_ACTOR_LABEL = "Dev user (no login yet)";
