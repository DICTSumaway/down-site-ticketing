import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * Return point after "Sign in with Google". Only @dict.gov.ph accounts are accepted, and only if the
 * admin already created that person (sign-up is off, so Google cannot create new accounts).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/login?error=google", origin));

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  const email = data?.user?.email?.toLowerCase() ?? "";
  const domain = (process.env.GOOGLE_ALLOWED_DOMAIN ?? "dict.gov.ph").toLowerCase();

  if (error || !email.endsWith(`@${domain}`)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?error=google", origin));
  }
  return NextResponse.redirect(new URL("/dashboard", origin));
}
