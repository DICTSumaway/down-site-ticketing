"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AdminIcon, type AdminIconName } from "./AdminIcon";

export type SubItem = { href: string; label: string; sub?: string; icon?: AdminIconName };
export type MenuItem = { href: string; label: string; children?: SubItem[] };
export type MenuUser = { fullName: string; roleLabel: string; company: string | null };

/** Logo files in public/logos/. A missing file is simply hidden. */
const LOGOS = [
  { src: "/logos/dict-r3.png", alt: "DICT Region 3" },
  { src: "/logos/bagong-pilipinas.png", alt: "Bagong Pilipinas" },
  { src: "/logos/free-wifi.png", alt: "Free Wi-Fi for All" },
];

function Logo({ src, alt }: { src: string; alt: string }) {
  const [ok, setOk] = useState(true);
  const ref = useRef<HTMLImageElement>(null);
  // The image may fail before React is ready to hear about it, so check once after loading too.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setOk(false);
  }, []);
  if (!ok) return null;
  // Plain <img>: tiny static files, fixed height so every logo lines up.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt={alt} onError={() => setOk(false)} className="block h-9 w-auto object-contain" />;
}

function isOn(href: string, pathname: string): boolean {
  if (href === "/tickets") return pathname === "/tickets" || /^\/tickets\/(?!new)/.test(pathname);
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** A menu entry with a dropdown (e.g. Admin): click to open; closes on a choice, outside click or Esc. */
function DropdownItem({ item, on }: { item: MenuItem; on: boolean }) {
  const pathname = usePathname();
  // Remember on which page it was opened: moving to another page closes it by itself.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpenOn(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenOn(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1 border-b-2 px-3 py-2 text-[14px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-gold ${
          on ? "border-gold text-white" : "border-transparent text-white/70 hover:text-white"
        }`}
      >
        {item.label}
        <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="fixed left-4 right-4 z-30 mt-1 rounded-[12px] border border-line bg-white p-1.5 text-ink shadow-lg md:absolute md:left-0 md:right-auto md:w-[340px]"
        >
          {item.children!.map((c) => {
            const here = pathname === c.href || (c.href !== "/admin" && pathname.startsWith(`${c.href}/`));
            return (
              <Link
                key={c.href}
                href={c.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={`flex items-start gap-3 rounded-[9px] px-3 py-2.5 hover:bg-soft ${here ? "bg-soft" : ""}`}
              >
                {c.icon && (
                  <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-[8px] bg-navy/10 text-navy">
                    <AdminIcon name={c.icon} className="h-[18px] w-[18px]" />
                  </span>
                )}
                <span className="leading-tight">
                  <b className="block text-[14px] font-semibold text-navy">{c.label}</b>
                  {c.sub && <span className="text-[12px] text-muted">{c.sub}</span>}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Slim navy top bar (logos are white/pale, made for a dark background): logos and name, menu (current page underlined in gold), signed-in user. */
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
    <header className="sticky top-0 z-20 bg-navy text-white shadow-[0_1px_0_rgba(0,0,0,.08)] print:hidden">
      <div className="mx-auto flex min-h-16 max-w-[1320px] flex-wrap items-center gap-x-6 gap-y-1 px-6 py-2">
        <Link href={user ? "/dashboard" : "/login"} className="flex shrink-0 items-center gap-3">
          <span className="flex items-center gap-2">
            {LOGOS.map((l) => (
              <Logo key={l.src} {...l} />
            ))}
          </span>
          <span className="leading-tight">
            <b className="block font-display text-[15px] font-semibold text-white">Down-Site Ticketing</b>
            <span className="block text-[11.5px] text-white/65">DICT Region III · Free Wi-Fi</span>
          </span>
        </Link>

        <nav className="order-3 flex w-full flex-wrap gap-1 md:order-none md:w-auto md:flex-1">
          {items.map((item) => {
            const on = isOn(item.href, pathname);
            if (item.children?.length) return <DropdownItem key={item.href} item={item} on={on} />;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`border-b-2 px-3 py-2 text-[14px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-gold ${
                  on ? "border-gold text-white" : "border-transparent text-white/70 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {user && (
          <div className="ml-auto flex items-center gap-3 md:ml-0">
            <span className="text-right leading-tight">
              <b className="block text-[13px] font-semibold text-white">{user.fullName}</b>
              <span className="text-[11.5px] text-white/65">
                {user.roleLabel}
                {user.company ? ` · ${user.company}` : ""}
              </span>
            </span>
            <form action={signOut}>
              <button className="btn !border-white/40 !px-3 !py-1 text-xs text-white hover:!border-white hover:bg-white/10">Sign out</button>
            </form>
          </div>
        )}
      </div>
    </header>
  );
}
