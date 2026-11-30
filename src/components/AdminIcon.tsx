/**
 * Small line icons for the Admin sections (drawn after the open-source Lucide set, ISC licence).
 * Plain SVG: no extra package. Colour follows the text colour (currentColor).
 */
export type AdminIconName =
  | "overview"
  | "users"
  | "providers"
  | "contracts"
  | "sites"
  | "settings"
  | "email"
  | "dashboard"
  | "tickets"
  | "list"
  | "newticket"
  | "reports"
  | "admin"
  | "menu"
  | "collapse"
  | "chevron"
  | "monitoring";

const PATHS: Record<AdminIconName, React.ReactNode> = {
  overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  providers: (
    // building
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <path d="M9 22v-4h6v4" />
      <path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01" />
    </>
  ),
  contracts: (
    // document with lines
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8M16 13H8M16 17H8" />
    </>
  ),
  sites: (
    // map pin
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  settings: (
    // sliders
    <>
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
      <path d="M1 14h6M9 8h6M17 16h6" />
    </>
  ),
  email: (
    // envelope
    <>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </>
  ),
  dashboard: (
    // gauge
    <>
      <path d="m12 14 4-4" />
      <path d="M3.34 19a10 10 0 1 1 17.32 0" />
    </>
  ),
  tickets: (
    // ticket
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2M13 17v2M13 11v2" />
    </>
  ),
  list: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </>
  ),
  newticket: (
    // plus in circle
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M8 12h8M12 8v8" />
    </>
  ),
  reports: (
    // bar chart
    <>
      <path d="M3 3v18h18" />
      <path d="M18 17V9M13 17V5M8 17v-3" />
    </>
  ),
  admin: (
    // shield
    <>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  collapse: (
    // double chevron left
    <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />
  ),
  chevron: <path d="m6 9 6 6 6-6" />,
  monitoring: (
    // activity pulse
    <path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />
  ),
};

export function AdminIcon({
  name,
  className = "h-5 w-5",
}: {
  name: AdminIconName;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}

/** The Admin sections, in one place: used by the header dropdown and the Admin page tiles. */
export const ADMIN_SECTIONS: {
  href: string;
  title: string;
  sub: string;
  icon: AdminIconName;
}[] = [
  {
    href: "/admin/users",
    title: "Users",
    sub: "Add people, roles, activation emails",
    icon: "users",
  },
  {
    href: "/admin/providers",
    title: "Providers",
    sub: "ISPs, their L1 / L2 / L3 emails, provider logins",
    icon: "providers",
  },
  {
    href: "/admin/contracts",
    title: "Contracts",
    sub: "Per provider and program, with dates",
    icon: "contracts",
  },
  {
    href: "/admin/sites",
    title: "Sites",
    sub: "Site list, and import from CSV",
    icon: "sites",
  },
  {
    href: "/admin/settings",
    title: "Settings",
    sub: "Escalation levels, reminders, credit bands, email mode",
    icon: "settings",
  },
  {
    href: "/admin/email",
    title: "Email log",
    sub: "Every email, sent or not; send queued now",
    icon: "email",
  },
];
