"use client";

import { AdminIcon } from "./AdminIcon";
import { setMobileOpen } from "./sidebar-store";

export type MenuUser = {
  fullName: string;
  roleLabel: string;
  company: string | null;
};

/** Thin bar above the page: ☰ (phones), the signed-in user and Sign out. */
export function TopBar({
  user,
  signOut,
}: {
  user: MenuUser | null;
  signOut: () => Promise<void>;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur print:hidden">
      <div className="flex min-h-14 items-center gap-3 px-4 md:px-6">
        {user && (
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
            className="-ml-1 rounded-[8px] p-2 text-navy hover:bg-soft md:hidden"
          >
            <AdminIcon name="menu" className="h-6 w-6" />
          </button>
        )}
        <b className="font-display text-[15px] font-semibold text-navy md:hidden">
          NOC Monitoring Ticketing
        </b>
        {user && (
          <div className="ml-auto flex items-center gap-3">
            <span className="text-right leading-tight">
              <b className="block text-[13px] font-semibold text-ink">
                {user.fullName}
              </b>
              <span className="text-[11.5px] text-muted">
                {user.roleLabel}
                {user.company ? ` · ${user.company}` : ""}
              </span>
            </span>
            <form action={signOut}>
              <button className="btn btn-ghost !px-3 !py-1 text-xs">
                Sign out
              </button>
            </form>
          </div>
        )}
      </div>
    </header>
  );
}
