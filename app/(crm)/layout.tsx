import { redirect } from "next/navigation";
import { signOut } from "@/lib/auth";
import { appUrl } from "@/lib/env";
import { suiteOn, suiteSignOutUrl } from "@/lib/suite";
import { seesJobCosting } from "@/lib/services/reports";
import { companyScope } from "@/lib/company-scope";
import { unreadTexts } from "@/lib/services/text-inbox";
import { chatUnread } from "@/lib/services/chat";
import { alertCount } from "@/lib/services/alerts";
import { requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import {
  AppShell,
  type CreateItem,
  type NavGroup,
  type NavItem,
} from "@/components/shell/app-shell";
import { COLLAPSED_COOKIE } from "@/components/shell/menu-cookie";
import { CompanySwitcher } from "./company-switcher";
import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { PhotoOutbox } from "./photos/photo-outbox";

// Techs: their day and their calendar, nothing else to wander into.
const TECH_NAV: NavGroup[] = [
  {
    items: [
      { href: "/my-day", label: "Today", icon: "sun" },
      { href: "/calendar", label: "Calendar", icon: "calendar" },
      { href: "/photos", label: "Photos", icon: "camera" },
    ],
  },
];

type Item = NavItem & { owner?: true };
const NAV: Record<"service" | "remodel", { title?: string; items: Item[] }[]> =
  {
    service: [
      {
        items: [
          { href: "/home", label: "Home", icon: "home" },
          { href: "/pipeline", label: "Pipeline", icon: "columns" },
          { href: "/calendar", label: "Calendar", icon: "calendar" },
          { href: "/dispatch", label: "Dispatch", icon: "truck" },
          { href: "/automations", label: "Automations", icon: "gear", owner: true },
        ],
      },
      {
        items: [
          { href: "/customers", label: "Customers", icon: "user" },
          { href: "/jobs", label: "Jobs", icon: "wrench" },
          { href: "/photos", label: "Photos", icon: "camera" },
          { href: "/plans", label: "Service plans", icon: "shield" },
          { href: "/purchase-orders", label: "Purchase orders", icon: "cart" },
        ],
      },
      {
        items: [
          { href: "/texts", label: "Texts", icon: "message" },
          { href: "/activity", label: "Activity", icon: "doc" },
          { href: "/pay", label: "Pay", icon: "dollar" },
          { href: "/crew", label: "Crew", icon: "users" },
          { href: "/timesheets", label: "Timesheets", icon: "clock" },
          { href: "/reports", label: "Reports", icon: "chart", owner: true },
        ],
      },
      {
        items: [
          { href: "/pricebook", label: "Price book", icon: "tag" },
          { href: "/my-day", label: "My day", icon: "sun" },
        ],
      },
    ],
    // Bulldog: grouped and titled like the remodeling CRM the office used before.
    remodel: [
      {
        title: "Sales",
        items: [
          { href: "/home", label: "Home", icon: "home" },
          { href: "/customers", label: "Customers", icon: "user" },
          { href: "/businesses", label: "Businesses", icon: "users" },
          { href: "/sales/list", label: "Sales list", icon: "doc" },
          { href: "/sales", label: "Sales pipeline", icon: "lead" },
          { href: "/appointments", label: "Appointments", icon: "calendar" },
          { href: "/chat", label: "Chat", icon: "message" },
          { href: "/tasks", label: "Tasks", icon: "task" },
          { href: "/automations", label: "Automations", icon: "gear", owner: true },
          { href: "/drips", label: "Drips", icon: "message", owner: true },
          { href: "/blasts", label: "Blast", icon: "message", owner: true },
          { href: "/activity", label: "Activity", icon: "message" },
        ],
      },
      {
        title: "Jobs",
        items: [
          { href: "/jobs/board", label: "Jobs pipeline", icon: "columns" },
          { href: "/jobs", label: "Jobs list", icon: "wrench" },
          { href: "/schedule", label: "Job schedule", icon: "calendar" },
          { href: "/change-orders", label: "Change orders", icon: "doc" },
          { href: "/work-orders", label: "Work orders", icon: "truck" },
          { href: "/photos", label: "Photos", icon: "camera" },
          { href: "/purchase-orders", label: "Purchase orders", icon: "cart" },
        ],
      },
      {
        title: "Documents",
        items: [
          { href: "/quotes", label: "Proposals", icon: "doc" },
          { href: "/invoices", label: "Invoices", icon: "invoice" },
          { href: "/financing", label: "Financing", icon: "dollar" },
        ],
      },
      {
        title: "Team",
        items: [
          { href: "/crew", label: "Crew", icon: "users" },
          { href: "/pay", label: "Pay", icon: "dollar" },
          { href: "/timesheets", label: "Timesheets", icon: "clock" },
          { href: "/metrics", label: "Metrics", icon: "chart", owner: true },
          { href: "/reports", label: "Reports", icon: "chart", owner: true },
          { href: "/job-costing", label: "Job costing", icon: "dollar", owner: true },
        ],
      },
    ],
  };

const CREATE: Record<"service" | "remodel", CreateItem[]> = {
  service: [
    { href: "/leads/new", label: "Lead", icon: "lead" },
    { href: "/customers?new=1", label: "Customer", icon: "user" },
    { href: "/crew/new", label: "Crew member", icon: "users" },
  ],
  remodel: [
    { href: "/sales?new=1", label: "Lead", icon: "lead" },
    { href: "/quotes?new=1", label: "Proposal", icon: "doc" },
    { href: "/jobs/new", label: "Job", icon: "wrench" },
    { href: "/customers?new=1", label: "Customer", icon: "user" },
    { href: "/businesses?new=1", label: "Business", icon: "users" },
    { href: "/crew/new", label: "Crew member", icon: "users" },
  ],
};

/** The tab shows which company is picked: its icon and its name after the page title. */
export async function generateMetadata(): Promise<Metadata> {
  const user = await requireUser();
  if (user.role === "tech") return {};
  const { current } = await companyScope();
  return { title: { default: current.name, template: `%s | ${current.name}` }, icons: iconsFor(current.kind === "remodel" ? "remodel" : "service") };
}

export default async function CrmLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const isTech = user.role === "tech";
  const scope = isTech ? null : await companyScope();
  const kind = scope?.current.kind;
  const [unread, alerts] = await Promise.all([kind === "service" ? unreadTexts(user) : kind === "remodel" ? chatUnread(user, scope!.current.id) : 0, isTech ? undefined : alertCount(user)]);

  const costing = kind === "remodel" && (await seesJobCosting(user, scope!.current.id));

  const groups: NavGroup[] = kind
    ? NAV[kind]
        .map((g) => ({
          title: g.title,
          items: g.items
            .filter((n) => !n.owner || user.role === "owner" || (n.href === "/job-costing" && costing))
            .map((n): NavItem => ({
              href: n.href,
              label: n.label,
              icon: n.icon,
              ...(n.href === "/texts" || n.href === "/chat" ? { badge: unread } : {}),
            })),
        }))
        .filter((g) => g.items.length)
    : TECH_NAV;

  async function logout() {
    "use server";
    if (!suiteOn()) return void (await signOut({ redirectTo: "/login" }));
    // Signed in through the suite: sign out there too, or "Sign in" would let them straight back in.
    // (Auth.js only redirects within this site, so leave its redirect off and go there ourselves.)
    await signOut({ redirect: false });
    redirect(suiteSignOutUrl(appUrl()));
  }

  return (
    <AppShell
      company={{
        name: scope?.current.name ?? "Degree of Comfort",
        color: scope?.current.color ?? "#2563eb",
      }}
      switcher={
        scope && scope.companies.length > 1 ? (
          <CompanySwitcher
            companies={scope.companies.map(
              ({ id, name, shortName, color }) => ({
                id,
                name,
                shortName,
                color,
              }),
            )}
            currentId={scope.current.id}
          />
        ) : undefined
      }
      groups={groups}
      theme={kind === "remodel" ? "remodel" : "service"}
      create={kind ? CREATE[kind] : []}
      searchable={!isTech}
      initialCollapsed={(await cookies()).get(COLLAPSED_COOKIE)?.value === "1"}
      user={{ name: user.name ?? user.email ?? "", role: user.role }}
      logout={logout}
      alerts={alerts}
    >
      {children}
      <PhotoOutbox />
    </AppShell>
  );
}
