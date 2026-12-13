"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import * as I from "@/components/ui/icons";
import { COLLAPSED_COOKIE } from "./menu-cookie";

export type IconName =
  | "home"
  | "calendar"
  | "columns"
  | "truck"
  | "wrench"
  | "user"
  | "users"
  | "shield"
  | "cart"
  | "invoice"
  | "dollar"
  | "chart"
  | "sun"
  | "tag"
  | "message"
  | "lead"
  | "gear";
export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  badge?: number;
};
export type NavGroup = { title?: string; items: NavItem[] };
export type CreateItem = { href: string; label: string; icon: IconName };

const ICONS: Record<
  IconName,
  (p: { className?: string }) => React.ReactElement
> = {
  home: I.HomeIcon,
  calendar: I.CalendarIcon,
  columns: I.ColumnsIcon,
  truck: I.TruckIcon,
  wrench: I.WrenchIcon,
  user: I.UserIcon,
  users: I.UsersIcon,
  shield: I.ShieldIcon,
  cart: I.CartIcon,
  invoice: I.InvoiceIcon,
  dollar: I.DollarIcon,
  chart: I.ChartIcon,
  sun: I.SunIcon,
  tag: I.TagIcon,
  message: I.Message,
  lead: I.LeadIcon,
  gear: I.GearIcon,
};

function Icon({
  name,
  className = "size-5",
}: {
  name: IconName;
  className?: string;
}) {
  const C = ICONS[name];
  return <C className={className} />;
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

/** The menu item for this page: the longest matching link, so /jobs/board lights "Jobs pipeline", not "Jobs list". */
function activeHref(pathname: string, groups: NavGroup[]) {
  return groups
    .flatMap((g) => g.items.map((n) => n.href))
    .filter((h) => isActive(pathname, h))
    .sort((a, b) => b.length - a.length)[0];
}

export function AppShell({
  company,
  switcher,
  groups,
  theme,
  create,
  searchable,
  initialCollapsed,
  user,
  logout,
  children,
}: {
  company: { name: string; color: string };
  switcher?: React.ReactNode;
  groups: NavGroup[];
  /** "remodel" switches to Bulldog's purple accent and filled menu highlight. */
  theme: "service" | "remodel";
  create: CreateItem[];
  searchable: boolean;
  initialCollapsed: boolean;
  user: { name: string; role: string };
  logout: () => Promise<void>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const current = activeHref(pathname, groups);
  const [collapsed, setCollapsedState] = useState(initialCollapsed);
  const setCollapsed = (v: boolean) => {
    setCollapsedState(v);
    document.cookie = `${COLLAPSED_COOKIE}=${v ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  };
  const [drawer, setDrawer] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  // Opening a page from the phone menu closes it.
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setDrawer(false);
  }

  const sidebar = (narrow: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={`flex items-center gap-2 px-4 pt-4 pb-3 ${narrow ? "justify-center px-2" : ""}`}
      >
        {narrow ? (
          <span
            className="size-3 rounded-full"
            style={{ backgroundColor: company.color }}
            title={company.name}
          />
        ) : (
          <div className="min-w-0 flex-1">
            {switcher ?? (
              <Link
                href="/"
                className="flex items-center gap-2 truncate text-lg font-semibold tracking-tight text-gray-900"
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: company.color }}
                />
                {company.name}
              </Link>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!narrow)}
          className="icon-btn hidden lg:inline-flex"
          aria-label={narrow ? "Open the menu" : "Shrink the menu"}
          title={narrow ? "Open the menu" : "Shrink the menu"}
        >
          <I.CollapseIcon className={`size-5 ${narrow ? "rotate-180" : ""}`} />
        </button>
      </div>

      {create.length > 0 && <CreateMenu items={create} narrow={narrow} />}

      <nav aria-label="Main" className="mt-2 flex-1 overflow-y-auto px-3 pb-3">
        {groups.map((group, gi) => (
          <div
            key={gi}
            className={`py-2 ${gi > 0 && !group.title ? "border-t border-gray-200" : ""}`}
          >
            {group.title &&
              (narrow ? (
                gi > 0 && <hr className="mx-2 mb-2 border-gray-200" />
              ) : (
                <p aria-hidden className="px-3 pt-1 pb-1.5 text-xs font-semibold tracking-wider text-gray-400 uppercase">
                  {group.title}
                </p>
              ))}
            <ul className="space-y-0.5" aria-label={group.title}>
              {group.items.map((n) => {
                const active = n.href === current;
                return (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      aria-current={active ? "page" : undefined}
                      title={narrow ? n.label : undefined}
                      className={`flex items-center gap-3 rounded-md px-3 py-2 text-[15px] transition pointer-coarse:py-3 ${narrow ? "justify-center px-0" : ""} ${active ? (theme === "remodel" ? "bg-brand/85 font-medium text-white" : "bg-brand/10 font-medium text-gray-900") : "text-gray-700 hover:bg-gray-100"}`}
                    >
                      <span className="relative">
                        <Icon
                          name={n.icon}
                          className={`size-5 ${active ? (theme === "remodel" ? "text-white" : "text-brand") : "text-gray-500"}`}
                        />
                        {narrow && !!n.badge && (
                          <span className="absolute -top-1 -right-1 size-2 rounded-full bg-red-500" />
                        )}
                      </span>
                      {narrow ? (
                        <span className="sr-only">{n.label}</span>
                      ) : (
                        n.label
                      )}
                      {!!n.badge && (
                        <>
                          {" "}
                          <span
                            className={`ml-auto rounded-full bg-red-500 px-1.5 text-xs font-semibold text-white ${narrow ? "sr-only" : ""}`}
                          >
                            {n.badge}
                            <span className="sr-only"> unread</span>
                          </span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-gray-200 bg-gray-50 px-3 py-3">
        <Link
          href="/settings"
          aria-current={isActive(pathname, "/settings") ? "page" : undefined}
          title={narrow ? "Settings" : undefined}
          className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 ${narrow ? "justify-center px-0" : ""} ${isActive(pathname, "/settings") ? "bg-brand/10 font-medium text-gray-900" : ""}`}
        >
          <I.GearIcon className="size-5 text-gray-500" />
          {narrow ? <span className="sr-only">Settings</span> : "Settings"}
        </Link>
        <div
          className={`mt-2 flex items-center gap-3 px-2 ${narrow ? "flex-col px-0" : ""}`}
        >
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
            style={{ backgroundColor: company.color }}
          >
            {initials(user.name)}
          </span>
          {!narrow && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium text-gray-900">
                {user.name}
              </div>
              <div className="text-xs text-gray-500 capitalize">
                {user.role}
              </div>
            </div>
          )}
          <form action={logout}>
            <button className="icon-btn" aria-label="Sign out" title="Sign out">
              <I.LogoutIcon className="size-5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-full flex-1" data-theme={theme}>
      <aside
        className={`sticky top-0 hidden h-dvh shrink-0 border-r border-gray-200 bg-white transition-[width] lg:block print:hidden ${collapsed ? "w-[72px]" : "w-64"}`}
      >
        {sidebar(collapsed)}
      </aside>

      {drawer && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Close the menu"
            className="absolute inset-0 bg-black/30"
            onClick={() => setDrawer(false)}
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl">
            {sidebar(false)}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-3 sm:px-5 print:hidden">
          <button
            type="button"
            className="icon-btn lg:hidden"
            aria-label="Open the menu"
            onClick={() => setDrawer(true)}
          >
            <I.MenuIcon className="size-6" />
          </button>
          {searchable ? (
            <form
              action="/search"
              role="search"
              className="relative max-w-2xl flex-1"
            >
              <I.SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-gray-400" />
              <input
                name="q"
                type="search"
                aria-label="Search records"
                placeholder="Search records"
                key={pathname}
                className="h-10 w-full rounded-md border border-transparent bg-slate-100 pr-3 pl-10 text-[15px] placeholder:text-gray-500 focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/20 focus:outline-none"
              />
            </form>
          ) : (
            <span className="flex-1 truncate font-semibold text-gray-900 lg:hidden">
              {company.name}
            </span>
          )}
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}

function CreateMenu({
  items,
  narrow,
}: {
  items: CreateItem[];
  narrow: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className={`relative ${narrow ? "px-3" : "px-4"}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={narrow ? "Create" : undefined}
        onClick={() => setOpen(!open)}
        className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-brand text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark pointer-coarse:h-11"
      >
        <I.Plus className="size-4" />
        {!narrow && "Create"}
      </button>
      {open && (
        <ul
          role="menu"
          aria-label="Create"
          className="absolute top-11 left-4 z-50 w-56 rounded-md border border-gray-200 bg-white py-1.5 shadow-lg"
        >
          {items.map((c) => (
            <li key={c.href} role="none">
              <Link
                role="menuitem"
                href={c.href}
                className="flex items-center gap-3 px-4 py-2 text-[15px] text-gray-800 hover:bg-gray-100 pointer-coarse:py-3"
              >
                <Icon name={c.icon} className="size-5 text-gray-500" />
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (
      (parts[0]?.[0] ?? "") +
      (parts.length > 1 ? parts[parts.length - 1][0] : "")
    ).toUpperCase() || "?"
  );
}
