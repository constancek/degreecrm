"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import * as I from "@/components/ui/icons";
import { COLLAPSED_COOKIE } from "./menu-cookie";

export type IconName =
  | "doc"
  | "home"
  | "calendar"
  | "columns"
  | "truck"
  | "wrench"
  | "user"
  | "users"
  | "shield"
  | "task"
  | "clock"
  | "cart"
  | "invoice"
  | "dollar"
  | "chart"
  | "sun"
  | "tag"
  | "message"
  | "lead"
  | "gear"
  | "camera";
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
  doc: I.DocIcon,
  home: I.HomeIcon,
  calendar: I.CalendarIcon,
  columns: I.ColumnsIcon,
  truck: I.TruckIcon,
  wrench: I.WrenchIcon,
  user: I.UserIcon,
  users: I.UsersIcon,
  shield: I.ShieldIcon,
  task: I.TaskIcon,
  clock: I.ClockIcon,
  cart: I.CartIcon,
  invoice: I.InvoiceIcon,
  dollar: I.DollarIcon,
  chart: I.ChartIcon,
  sun: I.SunIcon,
  tag: I.TagIcon,
  message: I.Message,
  lead: I.LeadIcon,
  gear: I.GearIcon,
  camera: I.CameraIcon,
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
  alerts,
  children,
}: {
  company: { name: string; color: string };
  switcher?: React.ReactNode;
  groups: NavGroup[];
  /** "remodel" switches to Bulldog's red accent and filled menu highlight. */
  theme: "service" | "remodel";
  create: CreateItem[];
  searchable: boolean;
  initialCollapsed: boolean;
  user: { name: string; role: string };
  logout: () => Promise<void>;
  /** New alerts for the bell; undefined = no bell (techs). */
  alerts?: number;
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

  const remodel = theme === "remodel";
  const navList = (narrow: boolean) => (
      <nav aria-label="Main" className="mt-2 flex-1 overflow-y-auto px-3 pb-3">
      {groups.map((group, gi) => (
        <div
          key={gi}
          className={`py-2 ${gi > 0 && (remodel || !group.title) ? "border-t border-gray-200" : ""}`}
        >
          {group.title &&
            (narrow ? (
              gi > 0 && <hr className="mx-2 mb-2 border-gray-200" />
            ) : (
              <p aria-hidden className={`px-3 pt-1 pb-1.5 text-xs ${remodel ? "font-medium text-gray-500" : "font-semibold text-gray-400"}`}>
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
                    className={`flex items-center gap-3 rounded-md px-3 py-2 text-[15px] transition pointer-coarse:py-3 ${narrow ? "justify-center px-0" : ""} ${active ? (remodel ? "bg-brand/80 text-white" : "bg-brand/10 font-medium text-gray-900") : remodel ? "text-gray-800 hover:bg-brand/5" : "text-gray-700 hover:bg-gray-100"}`}
                  >
                    <span className="relative">
                      <Icon
                        name={n.icon}
                        className={`size-5 ${active ? (remodel ? "text-white" : "text-brand") : remodel ? "text-gray-800" : "text-gray-500"}`}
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
  );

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

      {navList(narrow)}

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

  if (remodel) {
    const remodelSidebar = (narrow: boolean) => (
      <div className="flex h-full flex-col">
        <div className={`flex items-center gap-3 border-b border-gray-200 px-4 py-3 ${narrow ? "justify-center px-2" : ""}`}>
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
            style={{ backgroundColor: company.color }}
            title={company.name}
          >
            {initials(company.name)}
          </span>
          {!narrow && <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-gray-900">{company.name}</span>}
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
        {create.length > 0 && (
          <div className="pt-3">
            <CreateMenu items={create} narrow={narrow} />
          </div>
        )}
        {navList(narrow)}
        <Link
          href="/settings"
          aria-current={isActive(pathname, "/settings") ? "page" : undefined}
          title={narrow ? "Settings" : undefined}
          className={`flex items-center gap-3 border-t border-gray-200 bg-gray-50 px-5 py-3.5 text-[15px] text-gray-700 hover:bg-gray-100 ${narrow ? "justify-center px-0" : ""} ${isActive(pathname, "/settings") ? "font-medium text-gray-900" : ""}`}
        >
          <I.GearIcon className="size-5" />
          {narrow ? <span className="sr-only">Settings</span> : "Settings"}
        </Link>
      </div>
    );
    return (
      <div className="flex min-h-full flex-1 flex-col bg-white text-gray-800" data-theme={theme}>
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-gray-200 bg-white pr-3 sm:pr-5 print:hidden">
          <button type="button" className="icon-btn ml-2 lg:hidden" aria-label="Open the menu" onClick={() => setDrawer(true)}>
            <I.MenuIcon className="size-6" />
          </button>
          <div className={`hidden shrink-0 px-4 lg:block ${collapsed ? "w-[72px] px-2" : "w-60"}`}>{!collapsed && switcher}</div>
          {searchable && (
            <form action="/search" role="search" className="relative w-full max-w-xs">
              <I.SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-gray-400" />
              <input
                name="q"
                type="search"
                aria-label="Search records"
                placeholder="Search customers, jobs, invoices…"
                key={pathname}
                className="h-10 w-full border border-slate-200 bg-slate-50 pr-4 pl-10 text-sm placeholder:text-gray-400 focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/20 focus:outline-none"
              />
            </form>
          )}
          <div className="ml-auto flex items-center gap-1">
            {alerts !== undefined && <AlertBell count={alerts} />}
            <UserMenu user={user} color={company.color} logout={logout} />
          </div>
        </header>
        <div className="flex flex-1">
          <aside className={`sticky top-14 hidden h-[calc(100dvh-3.5rem)] shrink-0 border-r border-gray-200 bg-white transition-[width] lg:block print:hidden ${collapsed ? "w-[72px]" : "w-60"}`}>
            {remodelSidebar(collapsed)}
          </aside>
          {drawer && (
            <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
              <button type="button" aria-label="Close the menu" className="absolute inset-0 bg-black/30" onClick={() => setDrawer(false)} />
              <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
                {switcher && <div className="border-b border-gray-200 p-3">{switcher}</div>}
                <div className="min-h-0 flex-1">{remodelSidebar(false)}</div>
              </div>
            </div>
          )}
          <main className="flex min-w-0 flex-1 flex-col">{children}</main>
        </div>
      </div>
    );
  }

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
          {alerts !== undefined && <AlertBell count={alerts} className="ml-auto" />}
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}

function AlertBell({ count, className = "" }: { count: number; className?: string }) {
  const label = count ? `Alerts, ${count === 99 ? "99 or more" : count} new` : "Alerts";
  return (
    <Link href="/alerts" aria-label={label} title={label} className={`icon-btn relative shrink-0 ${className}`}>
      <I.BellIcon className="size-5" />
      {count > 0 && (
        <span aria-hidden className="code absolute -top-0.5 -right-0.5 min-w-4 bg-brand px-1 text-center text-[10px] leading-4 font-semibold text-white">
          {count === 99 ? "99+" : count}
        </span>
      )}
    </Link>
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
        className="flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-brand text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark pointer-coarse:h-11"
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

/** Bulldog's top-right user button: name and initials, opens Sign out. */
function UserMenu({ user, color, logout }: { user: { name: string; role: string }; color: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative ml-auto">
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} className="flex items-center gap-2 py-1 pr-2 pl-1 hover:bg-gray-100">
        <span aria-hidden className="flex size-8 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ backgroundColor: color }}>
          {initials(user.name)}
        </span>
        <span className="hidden text-sm font-medium text-gray-800 sm:inline">{user.name}</span>
        <I.ChevronDown className="size-4 text-gray-500" />
      </button>
      {open && (
        <div role="menu" aria-label="Account" className="absolute top-11 right-0 z-50 w-52 rounded-lg border border-gray-200 bg-white py-1.5 shadow-lg">
          <p className="px-4 py-1.5 text-xs text-gray-500 capitalize">{user.role}</p>
          <Link href="/settings?section=profile" role="menuitem" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-800 hover:bg-gray-100">
            <I.UserIcon className="size-4" /> My profile
          </Link>
          <form action={logout}>
            <button role="menuitem" className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-800 hover:bg-gray-100">
              <I.LogoutIcon className="size-4" /> Sign out
            </button>
          </form>
        </div>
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
