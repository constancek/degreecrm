import { signOut } from "@/lib/auth";
import { companyScope } from "@/lib/company-scope";
import { unreadTexts } from "@/lib/services/text-inbox";
import { requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import { AppShell, type CreateItem, type NavItem } from "@/components/shell/app-shell";
import { COLLAPSED_COOKIE } from "@/components/shell/menu-cookie";
import { CompanySwitcher } from "./company-switcher";

// Techs: their day and their calendar, nothing else to wander into.
const TECH_NAV: NavItem[][] = [
  [
    { href: "/my-day", label: "Today", icon: "sun" },
    { href: "/calendar", label: "Calendar", icon: "calendar" },
  ],
];

type Item = NavItem & { owner?: true };
const NAV: Record<"service" | "remodel", Item[][]> = {
  service: [
    [
      { href: "/home", label: "Home", icon: "home" },
      { href: "/pipeline", label: "Pipeline", icon: "columns" },
      { href: "/calendar", label: "Calendar", icon: "calendar" },
      { href: "/dispatch", label: "Dispatch", icon: "truck" },
    ],
    [
      { href: "/customers", label: "Customers", icon: "user" },
      { href: "/jobs", label: "Jobs", icon: "wrench" },
      { href: "/plans", label: "Service plans", icon: "shield" },
      { href: "/purchase-orders", label: "Purchase orders", icon: "cart" },
    ],
    [
      { href: "/texts", label: "Texts", icon: "message" },
      { href: "/pay", label: "Pay", icon: "dollar" },
      { href: "/crew", label: "Crew", icon: "users" },
      { href: "/reports", label: "Reports", icon: "chart", owner: true },
    ],
    [
      { href: "/pricebook", label: "Price book", icon: "tag" },
      { href: "/my-day", label: "My day", icon: "sun" },
    ],
  ],
  remodel: [
    [
      { href: "/home", label: "Home", icon: "home" },
      { href: "/jobs", label: "Jobs", icon: "wrench" },
    ],
    [
      { href: "/customers", label: "Customers", icon: "user" },
      { href: "/invoices", label: "Invoices", icon: "invoice" },
      { href: "/purchase-orders", label: "Purchase orders", icon: "cart" },
    ],
    [
      { href: "/crew", label: "Crew", icon: "users" },
      { href: "/pay", label: "Pay", icon: "dollar" },
      { href: "/reports", label: "Reports", icon: "chart", owner: true },
    ],
  ],
};

const CREATE: Record<"service" | "remodel", CreateItem[]> = {
  service: [
    { href: "/leads/new", label: "Lead", icon: "lead" },
    { href: "/customers?new=1", label: "Customer", icon: "user" },
    { href: "/crew/new", label: "Crew member", icon: "users" },
  ],
  remodel: [
    { href: "/jobs/new", label: "Job", icon: "wrench" },
    { href: "/customers?new=1", label: "Customer", icon: "user" },
    { href: "/crew/new", label: "Crew member", icon: "users" },
  ],
};

export default async function CrmLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const isTech = user.role === "tech";
  const scope = isTech ? null : await companyScope();
  const kind = scope?.current.kind;
  const unread = kind === "service" ? await unreadTexts(user) : 0;

  const groups: NavItem[][] = kind
    ? NAV[kind]
        .map((g) => g.filter((n) => !n.owner || user.role === "owner").map((n): NavItem => ({ href: n.href, label: n.label, icon: n.icon, ...(n.href === "/texts" ? { badge: unread } : {}) })))
        .filter((g) => g.length)
    : TECH_NAV;

  async function logout() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <AppShell
      company={{ name: scope?.current.name ?? "Degree of Comfort", color: scope?.current.color ?? "#2563eb" }}
      switcher={scope && scope.companies.length > 1 ? <CompanySwitcher companies={scope.companies.map(({ id, name, shortName, color }) => ({ id, name, shortName, color }))} currentId={scope.current.id} /> : undefined}
      groups={groups}
      create={kind ? CREATE[kind] : []}
      searchable={!isTech}
      initialCollapsed={(await cookies()).get(COLLAPSED_COOKIE)?.value === "1"}
      user={{ name: user.name ?? user.email ?? "", role: user.role }}
      logout={logout}
    >
      {children}
    </AppShell>
  );
}
