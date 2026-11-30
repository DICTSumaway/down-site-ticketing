import { signOutAction } from "@/app/auth-actions";
import { getSession, ROLE_LABELS } from "@/lib/auth";
import { canManageUsers, canOpenTickets } from "@/lib/tickets/rules";
import { ADMIN_SECTIONS } from "./AdminIcon";
import { Sidebar, SignedOutBar, type MenuItem } from "./Sidebar";
import { TopBar } from "./TopBar";

/** The left menu for whoever is signed in (nothing on the login page). */
export async function NavSidebar() {
  const user = (await getSession())?.user ?? null;
  if (!user) return null;

  const items: MenuItem[] = [
    { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  ];
  const ticketItems: MenuItem["children"] = [
    {
      href: "/tickets",
      label: "All tickets",
      sub: "Search and filter tickets",
      icon: "list",
    },
  ];
  if (canOpenTickets(user.role)) {
    ticketItems.push({
      href: "/tickets/new",
      label: "New ticket",
      sub: "Report a site that is down",
      icon: "newticket",
    });
  }
  items.push({
    href: "/tickets",
    label: "Tickets",
    icon: "tickets",
    children: ticketItems,
  });
  items.push({ href: "/reports", label: "Reports", icon: "reports" });
  if (user.role !== "provider") {
    items.push({ href: "/monitoring", label: "Monitoring", icon: "monitoring" });
  }
  if (canManageUsers(user.role)) {
    items.push({
      href: "/admin",
      label: "Admin",
      icon: "admin",
      children: [
        {
          href: "/admin",
          label: "Overview",
          sub: "All admin sections at a glance",
          icon: "overview",
        },
        ...ADMIN_SECTIONS.map((a) => ({
          href: a.href,
          label: a.title,
          sub: a.sub,
          icon: a.icon,
        })),
      ],
    });
  }
  return <Sidebar items={items} />;
}

/** Bar above the page: the signed-in user and Sign out (navy logo bar when signed out). */
export async function NavTopBar() {
  const user = (await getSession())?.user ?? null;
  if (!user) return <SignedOutBar />;
  return (
    <TopBar
      user={{
        fullName: user.fullName,
        roleLabel: ROLE_LABELS[user.role],
        company: user.providerName,
      }}
      signOut={signOutAction}
    />
  );
}

export function NavTopBarFallback() {
  return (
    <div className="sticky top-0 z-20 min-h-14 border-b border-line bg-white" />
  );
}
