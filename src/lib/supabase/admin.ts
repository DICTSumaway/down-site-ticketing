import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * ADMIN Supabase client using the SECRET key. It bypasses Row-Level Security.
 * Use it ONLY for admin tasks that need it (creating users, password links), and only
 * after checking that the signed-in person is a dict_admin.
 * Everything else must use the per-user client in ./server.ts so RLS applies.
 * "server-only" makes the build fail if this file is ever imported into browser code.
 */
let client: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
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
