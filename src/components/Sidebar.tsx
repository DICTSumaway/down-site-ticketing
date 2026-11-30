"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AdminIcon, type AdminIconName } from "./AdminIcon";
import {
  setCollapsed,
  setMobileOpen,
  useCollapsed,
  useMobileOpen,
} from "./sidebar-store";

export type SubItem = {
  href: string;
  label: string;
  sub?: string;
  icon: AdminIconName;
};
export type MenuItem = {
  href: string;
  label: string;
  icon: AdminIconName;
  children?: SubItem[];
};

/** Logo files in public/logos/. A missing file is simply hidden. */
const LOGOS = [
  { src: "/logos/dict-r3.png", alt: "DICT Region 3" },
  { src: "/logos/bagong-pilipinas.png", alt: "Bagong Pilipinas" },
  { src: "/logos/free-wifi.png", alt: "Free Wi-Fi for All" },
];

function Logo({ src, alt, size = "h-12" }: { src: string; alt: string; size?: string }) {
  const [ok, setOk] = useState(true);
  const ref = useRef<HTMLImageElement>(null);
  // The image may fail before React is ready to hear about it, so check once after loading too.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setOk(false);
  }, []);
  if (!ok) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      onError={() => setOk(false)}
      className={`block ${size} w-auto max-w-[80px] object-contain`}
    />
  );
}

/** Is this link the page we are on? ("/tickets" must not light up on "/tickets/new".) */
function isHere(href: string, pathname: string): boolean {
  if (href === "/tickets")
    return pathname === "/tickets" || /^\/tickets\/(?!new)/.test(pathname);
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}
function inGroup(item: MenuItem, pathname: string): boolean {
  return (
    (item.children ?? []).some((c) => isHere(c.href, pathname)) ||
    isHere(item.href, pathname)
  );
}

const ROW =
  "flex w-full items-center gap-3 rounded-[9px] px-3 py-2 text-[14px] font-medium transition-colors";
const ROW_ON = "bg-white/15 text-white";
const ROW_OFF = "text-white/75 hover:bg-white/10 hover:text-white";

function Group({
  item,
  pathname,
  rail,
}: {
  item: MenuItem;
  pathname: string;
  rail: boolean;
}) {
  const active = inGroup(item, pathname);
  const [open, setOpen] = useState(active);
  if (rail) {
    // icons-only: the group icon goes to the group's main page
    return (
      <Link
        href={item.href}
        title={item.label}
        className={`${ROW} justify-center ${active ? ROW_ON : ROW_OFF}`}
      >
        <AdminIcon name={item.icon} />
      </Link>
    );
  }
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`${ROW} ${active && !open ? ROW_ON : ROW_OFF}`}
      >
        <AdminIcon name={item.icon} />
        <span className="flex-1 text-left">{item.label}</span>
        <AdminIcon
          name="chevron"
          className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mt-0.5 mb-1 ml-[22px] space-y-0.5 border-l border-white/15 pl-2">
          {item.children!.map((c) => {
            const here = isHere(c.href, pathname);
            return (
              <Link
                key={c.href}
                href={c.href}
                title={c.sub}
                aria-current={here ? "page" : undefined}
                className={`flex items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13.5px] ${here ? ROW_ON : ROW_OFF}`}
              >
                <AdminIcon
                  name={c.icon}
                  className="h-[17px] w-[17px] flex-none"
                />
                <span>{c.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Items({ items, rail }: { items: MenuItem[]; rail: boolean }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-1">
      {items.map((item) => {
        if (item.children && item.children.length > 1) {
          return (
            <Group
              key={item.href}
              item={item}
              pathname={pathname}
              rail={rail}
            />
          );
        }
        const here =
          isHere(item.href, pathname) ||
          (item.children?.length === 1 &&
            isHere(item.children[0].href, pathname));
        return (
          <Link
            key={item.href}
            href={item.href}
            title={rail ? item.label : undefined}
            aria-current={here ? "page" : undefined}
            className={`${ROW} ${rail ? "justify-center" : ""} ${here ? ROW_ON : ROW_OFF}`}
          >
            <AdminIcon name={item.icon} />
            {!rail && <span>{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand({ compact }: { compact: boolean }) {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5 px-1">
      {compact ? (
        <Logo {...LOGOS[0]} size="h-10" />
      ) : (
        <span className="leading-tight">
          <span className="mb-2 flex items-center gap-2">
            {LOGOS.map((l) => (
              <Logo key={l.src} {...l} />
            ))}
          </span>
          <b className="block font-display text-[15px] font-semibold text-white">
            DICT Region 3 - NOC Monitoring
          </b>
          <span className="block text-[11.5px] text-white/65">
            Ticketing
          </span>
        </span>
      )}
    </Link>
  );
}

/** Left menu: full width with labels, or icons only (« button); a slide-out drawer on phones. */
export function Sidebar({ items }: { items: MenuItem[] }) {
  const collapsed = useCollapsed();
  const mobileOpen = useMobileOpen();
  return (
    <>
      {/* desktop */}
      <aside
        className={`sticky top-0 hidden h-screen flex-none flex-col bg-navy text-white transition-[width] duration-200 md:flex print:hidden ${
          collapsed ? "w-[68px]" : "w-[252px]"
        }`}
      >
        <div
          className={`border-b border-white/10 py-4 ${collapsed ? "px-3" : "px-4"}`}
        >
          <Brand compact={collapsed} />
        </div>
        <div
          className={`flex-1 overflow-y-auto py-3 ${collapsed ? "px-2" : "px-3"}`}
        >
          <Items items={items} rail={collapsed} />
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? "Show menu" : "Hide menu (icons only)"}
          className={`flex items-center gap-2 border-t border-white/10 px-4 py-3 text-[13px] text-white/70 hover:bg-white/10 hover:text-white ${
            collapsed ? "justify-center" : ""
          }`}
        >
          <AdminIcon
            name="collapse"
            className={`h-5 w-5 transition-transform ${collapsed ? "rotate-180" : ""}`}
          />
          {!collapsed && <span>Hide menu</span>}
        </button>
      </aside>

      {/* phone: slide-out drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden print:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[272px] flex-col bg-navy text-white shadow-xl">
            <div className="border-b border-white/10 px-4 py-4">
              <Brand compact={false} />
            </div>
            {/* any link click closes the drawer */}
            <div
              className="flex-1 overflow-y-auto px-3 py-3"
              onClick={(e) =>
                (e.target as HTMLElement).closest("a") && setMobileOpen(false)
              }
            >
              <Items items={items} rail={false} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

/** Login page: just the navy logo bar. */
export function SignedOutBar() {
  return (
    <header className="bg-navy text-white print:hidden">
      <div className="mx-auto flex min-h-16 max-w-[1320px] items-center px-6 py-2">
        <Brand compact={false} />
      </div>
    </header>
  );
}
