import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * Opens a one-time "set your password" link made by the admin (Admin → Users).
 * The link carries a hashed token; verifying it signs the person in, then they choose a password.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  if (tokenHash && (type === "recovery" || type === "invite" || type === "magiclink")) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL("/account/password", origin));
  }

  return NextResponse.redirect(new URL("/login?error=link", origin));
}
