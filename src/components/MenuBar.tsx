"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type MenuItem = { href: string; label: string };
export type MenuUser = { fullName: string; roleLabel: string; company: string | null };

function isOn(href: string, pathname: string): boolean {
  if (href === "/tickets") return pathname === "/tickets" || /^\/tickets\/(?!new)/.test(pathname);
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Sticky navy menu bar; the current page is highlighted in gold. Shows who is signed in. */
export function MenuBar({
  items,
  user,
  signOut,
}: {
  items: MenuItem[];
  user: MenuUser | null;
  signOut: () => Promise<void>;
}) {
  const pathname = usePathname();
  return (
    <div className="sticky top-0 z-20 bg-navy shadow-[0_2px_8px_rgba(0,20,50,.18)] print:hidden">
      <div className="mx-auto flex min-h-[52px] max-w-[1320px] flex-wrap items-center gap-2 px-6 py-2">
        <nav className="flex flex-1 flex-wrap justify-center gap-1">
          {items.map((item) => {
            const on = isOn(item.href, pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`rounded px-3.5 py-2 text-[17px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-gold ${
                  on ? "bg-navy2 text-goldtxt" : "text-white hover:bg-white/10"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        {user && (
          <div className="flex items-center gap-3 text-sm text-white">
            <span className="text-right leading-tight">
              <b className="block font-display font-semibold">{user.fullName}</b>
              <span className="text-xs text-goldtxt">
                {user.roleLabel}
                {user.company ? ` · ${user.company}` : ""}
              </span>
            </span>
            <form action={signOut}>
              <button className="rounded-full border border-white/60 px-3 py-1 text-xs font-semibold hover:bg-white hover:text-navy">
                Sign out
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
