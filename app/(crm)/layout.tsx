import Link from "next/link";
import { signOut } from "@/lib/auth";
import { companyScope } from "@/lib/company-scope";
import { unreadTexts } from "@/lib/services/text-inbox";
import { requireUser } from "@/lib/session";
import { Plus } from "@/components/ui/icons";
import { CompanySwitcher } from "./company-switcher";

// Techs: their day and their calendar, nothing else to wander into.
const TECH_NAV = [
  { href: "/my-day", label: "Today" },
  { href: "/calendar", label: "Calendar" },
];
const NAV = {
  service: [
    { href: "/pipeline", label: "Pipeline" },
    { href: "/calendar", label: "Calendar" },
    { href: "/dispatch", label: "Dispatch" },
    { href: "/jobs", label: "Jobs" },
    { href: "/customers", label: "Customers" },
    { href: "/texts", label: "Texts" },
    { href: "/plans", label: "Plans" },
    { href: "/purchase-orders", label: "Purchase orders" },
    { href: "/crew", label: "Crew" },
    { href: "/pay", label: "Pay" },
    { href: "/reports", label: "Reports", owner: true },
    { href: "/my-day", label: "My day" },
    { href: "/pricebook", label: "Price book" },
    { href: "/settings", label: "Settings" },
  ],
  remodel: [
    { href: "/jobs", label: "Jobs" },
    { href: "/customers", label: "Customers" },
    { href: "/invoices", label: "Invoices" },
    { href: "/purchase-orders", label: "Purchase orders" },
    { href: "/crew", label: "Crew" },
    { href: "/pay", label: "Pay" },
    { href: "/reports", label: "Reports", owner: true },
    { href: "/settings", label: "Settings" },
  ],
};

export default async function CrmLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const isTech = user.role === "tech";
  const scope = isTech ? null : await companyScope();
  const remodel = scope?.current.kind === "remodel";
  const nav = scope ? NAV[scope.current.kind].filter((n) => !("owner" in n) || user.role === "owner") : TECH_NAV;

  const unread = scope?.current.kind === "service" ? await unreadTexts(user) : 0;

  async function logout() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="bg-brand text-white" style={scope ? { backgroundColor: scope.current.color } : undefined}>
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:gap-x-6 ${isTech ? "sm:flex-nowrap" : ""}`}>
          {scope && scope.companies.length > 1 ? (
            <CompanySwitcher companies={scope.companies.map(({ id, name, shortName }) => ({ id, name, shortName }))} currentId={scope.current.id} />
          ) : (
            <Link href="/" className="font-semibold tracking-tight whitespace-nowrap">
              {scope?.current.name ?? "Degree of Comfort"}
            </Link>
          )}
          {/* The menu gets its own row on phones, and everywhere for the office, whose menu is long. */}
          <nav className={`order-last flex w-full min-w-0 gap-4 overflow-x-auto py-1 text-sm whitespace-nowrap text-white/80 ${isTech ? "sm:order-none sm:w-auto sm:py-0" : "md:flex-wrap md:gap-x-5 md:gap-y-1"}`}>
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="hover:text-white">
                {n.label}
                {n.href === "/texts" && unread > 0 && " "}
                {n.href === "/texts" && unread > 0 && (
                  <span className="rounded-full bg-white px-1.5 text-xs font-semibold text-brand">
                    {unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-3 text-sm">
            {isTech ? (
              <Link href="/settings" className="rounded px-2 py-1 whitespace-nowrap text-white/80 hover:bg-white/10 hover:text-white">
                Account
              </Link>
            ) : (
              <Link
                href={remodel ? "/jobs/new" : "/leads/new"}
                className="inline-flex min-h-9 items-center gap-1 rounded-md bg-white/15 px-2.5 font-medium whitespace-nowrap text-white hover:bg-white/25 md:px-3"
                aria-label={remodel ? "New job" : "New lead"}
              >
                <Plus />
                <span className="hidden md:inline">{remodel ? "New job" : "New lead"}</span>
              </Link>
            )}
            <span className="hidden whitespace-nowrap text-white/80 xl:inline">
              {user.name} · {user.role}
            </span>
            <form action={logout}>
              <button className="rounded px-2 py-1 whitespace-nowrap text-white/80 hover:bg-white/10 hover:text-white">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
