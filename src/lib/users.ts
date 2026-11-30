import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Makes a one-time "set your password" link for an existing account, WITHOUT sending any email.
 * The admin copies the link and sends it to the person (Gmail, Viber...). It expires after the Supabase
 * "Email OTP Expiration" (set to 24 hours in production) and works only once.
 */
export async function makePasswordLink(email: string): Promise<string> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const { data, error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
  if (error || !data?.properties?.hashed_token) {
    throw new Error(error?.message ?? "Could not create the password link.");
  }
  const url = new URL("/auth/confirm", site);
  url.searchParams.set("token_hash", data.properties.hashed_token);
  url.searchParams.set("type", "recovery");
  return url.toString();
}
