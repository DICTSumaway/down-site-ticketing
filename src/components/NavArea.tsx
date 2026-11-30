import { signOutAction } from "@/app/auth-actions";
import { getSession, ROLE_LABELS } from "@/lib/auth";
import { canManageUsers, canOpenTickets } from "@/lib/tickets/rules";
import { ADMIN_SECTIONS } from "./AdminIcon";
import { MenuBar, type MenuItem } from "./MenuBar";

/** Builds the menu for whoever is signed in (empty bar on the login page). */
export async function NavArea() {
  const session = await getSession();
  const user = session?.user ?? null;

  const items: MenuItem[] = [];
  if (user) {
    items.push({ href: "/dashboard", label: "Dashboard" });
    items.push({ href: "/tickets", label: "Tickets" });
    if (canOpenTickets(user.role)) items.push({ href: "/tickets/new", label: "New ticket" });
    items.push({ href: "/reports", label: "Reports" });
    if (canManageUsers(user.role)) {
      items.push({
        href: "/admin",
        label: "Admin",
        children: [
          { href: "/admin", label: "Overview", sub: "All admin sections at a glance", icon: "overview" },
          ...ADMIN_SECTIONS.map((a) => ({ href: a.href, label: a.title, sub: a.sub, icon: a.icon })),
        ],
      });
    }
  }

  return (
    <MenuBar
      items={items}
      user={user ? { fullName: user.fullName, roleLabel: ROLE_LABELS[user.role], company: user.providerName } : null}
      signOut={signOutAction}
    />
  );
}

export function NavAreaFallback() {
  return <div className="sticky top-0 z-20 min-h-16 bg-navy" />;
}
