import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { Role } from "@/lib/tickets/rules";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  providerId: string | null;
  providerName: string | null;
};

type ProfileRow = {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  provider_id: string | null;
  active: boolean;
  provider: { name: string } | null;
};

/**
 * Who is signed in? Returns null when not signed in.
 * `profile: null` means signed in but with no (active) profile, i.e. no access.
 * Cached per request, so calling it many times costs one lookup.
 */
export const getSession = cache(
  async (): Promise<{ userId: string; email: string; user: CurrentUser | null } | null> => {
    const supabase = await createSupabaseServer();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (!userId) return null;
    const email = (data.claims.email as string | undefined) ?? "";

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, full_name, email, role, provider_id, active, provider:providers ( name )")
      .eq("id", userId)
      .maybeSingle<ProfileRow>();

    if (!profile || !profile.active) return { userId, email, user: null };
    return {
      userId,
      email,
      user: {
        id: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        role: profile.role,
        providerId: profile.provider_id,
        providerName: profile.provider?.name ?? null,
      },
    };
  },
);

/** For pages: the signed-in user with an active profile, or redirect to /login or /no-access. */
export async function requireUser(): Promise<CurrentUser> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.user) redirect("/no-access");
  return session.user;
}

/** For pages that only some roles may open (e.g. admin screens). */
export async function requireRole(roles: Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/tickets");
  return user;
}

export const ROLE_LABELS: Record<Role, string> = {
  dict_admin: "DICT Admin",
  dict_engineer: "DICT Engineer",
  provider: "Provider",
  viewer: "Viewer",
};
