"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/tickets", label: "Tickets", match: (p: string) => p === "/tickets" || /^\/tickets\/(?!new)/.test(p) },
  { href: "/tickets/new", label: "New ticket", match: (p: string) => p === "/tickets/new" },
];

/** Sticky navy menu bar; the current page is highlighted in gold. */
export function MenuBar() {
  const pathname = usePathname();
  return (
    <div className="sticky top-0 z-20 bg-navy shadow-[0_2px_8px_rgba(0,20,50,.18)]">
      <nav className="mx-auto flex max-w-[1320px] flex-wrap justify-center gap-1 px-6 py-2">
        {ITEMS.map((item) => {
          const on = item.match(pathname);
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
    </div>
  );
}
