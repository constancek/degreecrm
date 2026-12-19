// The customer portal frame (Bulldog, DripJobs-style): a top bar with the company, language and phone; a left menu
// with the customer's pages and the company's links; the page in the middle. Phones get a slide-in menu.

import type { PortalFrame } from "@/lib/services/portal";
import { IconBuilding, IconCalendarPlus, IconDoc, IconGlobe, IconInvoice, IconMail, IconPhone, IconStar, SocialIcon } from "./icons";
import { LanguagePicker } from "./language-picker";
import { PortalDrawer } from "./portal-drawer";

export type PortalPage = "proposals" | "invoices" | "appointment" | "settings" | "documents" | null;

/** The portal's navy: menu highlight and headings (the document cards use the company colour). */
export const PORTAL_NAVY = "#1f2d4d";

const digits = (p: string) => p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

function Nav({ frame, active }: { frame: PortalFrame; active: PortalPage }) {
  const l = frame.links;
  const out = { target: "_blank", rel: "noreferrer" } as const;
  const item = (on: boolean) =>
    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${on ? "font-medium text-white shadow-sm" : "text-gray-700 hover:bg-gray-100"}`;
  const style = (on: boolean) => (on ? { backgroundColor: PORTAL_NAVY } : undefined);
  return (
    <>
      <nav aria-label="Your portal" className="space-y-1">
        {l.proposals && (
          <a href={l.proposals} className={item(active === "proposals")} style={style(active === "proposals")} aria-current={active === "proposals" ? "page" : undefined}>
            <IconDoc /> My Proposals
          </a>
        )}
        {l.invoices && (
          <a href={l.invoices} className={item(active === "invoices")} style={style(active === "invoices")} aria-current={active === "invoices" ? "page" : undefined}>
            <IconInvoice /> My Invoices
          </a>
        )}
        {l.appointment && (
          <a href={l.appointment} className={item(active === "appointment")} style={style(active === "appointment")} aria-current={active === "appointment" ? "page" : undefined}>
            <IconCalendarPlus /> Request Appointment
          </a>
        )}
        <a href={l.settings} className={item(active === "settings")} style={style(active === "settings")} aria-current={active === "settings" ? "page" : undefined}>
          <IconMail /> Email Settings
        </a>
        {l.website && (
          <a href={l.website} {...out} className={item(false)}>
            <IconGlobe /> Visit Website
          </a>
        )}
        {l.reviews && (
          <a href={l.reviews} {...out} className={item(false)}>
            <IconStar /> Reviews
          </a>
        )}
        {l.documents && (
          <a href={l.documents} className={item(active === "documents")} style={style(active === "documents")} aria-current={active === "documents" ? "page" : undefined}>
            <IconBuilding /> Company Documents
          </a>
        )}
      </nav>
      {frame.socials.length > 0 && (
        <div className="mt-5 border-t border-gray-200 pt-5">
          <p className="px-3 text-xs font-medium tracking-wider text-gray-500 uppercase">Follow us</p>
          <ul className="mt-3 flex flex-wrap gap-2 px-3">
            {frame.socials.map((s) => (
              <li key={s.key}>
                <a href={s.href} {...out} aria-label={s.label} className="flex size-9 items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200">
                  <SocialIcon name={s.key} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function Logo({ frame }: { frame: PortalFrame }) {
  return frame.company.logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- the company's own logo
    <img src={frame.company.logo} alt={frame.company.name} className="mx-auto h-24 w-auto max-w-[10rem] object-contain" />
  ) : (
    <p className="text-center text-lg font-semibold text-gray-900">{frame.company.name}</p>
  );
}

export function PortalShell({ frame, active, children }: { frame: PortalFrame; active: PortalPage; children: React.ReactNode }) {
  const phone = digits(frame.company.phone);
  return (
    <div data-theme="remodel" data-portal className="min-h-screen bg-gray-100" style={{ "--color-brand": PORTAL_NAVY, "--color-brand-dark": "#141d33", "--portal-navy": PORTAL_NAVY } as React.CSSProperties}>
      {/* Google's translator adds a bar on top; keep the page where it is. */}
      <style>{`.goog-te-banner-frame,.skiptranslate>iframe{display:none!important}body{top:0!important}`}</style>
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white">
        <div className="flex h-14 items-center gap-3 px-4 lg:px-5">
          <PortalDrawer label={frame.company.name}>
            <div className="mb-5">
              <Logo frame={frame} />
            </div>
            <Nav frame={frame} active={active} />
          </PortalDrawer>
          <p className="min-w-0 flex-1 truncate text-lg font-bold lg:text-xl" style={{ color: PORTAL_NAVY }}>
            {frame.company.name}
          </p>
          <div className="hidden lg:block">
            <LanguagePicker />
          </div>
          {phone && (
            <>
              <a href={`tel:${phone}`} className="hidden items-center gap-1.5 text-sm text-gray-700 hover:text-gray-900 lg:flex">
                <IconPhone /> {phone}
              </a>
              <a href={`tel:${phone}`} aria-label={`Call ${frame.company.name}`} className="flex size-10 items-center justify-center rounded-full bg-emerald-600 text-white lg:hidden">
                <IconPhone className="size-5" />
              </a>
            </>
          )}
        </div>
        <div className="border-t border-gray-100 px-4 py-2 lg:hidden">
          <LanguagePicker compact />
        </div>
      </header>
      <div className="flex">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-64 shrink-0 overflow-y-auto border-r border-gray-200 bg-white px-5 py-6 lg:block">
          <div className="mb-6">
            <Logo frame={frame} />
          </div>
          <Nav frame={frame} active={active} />
        </aside>
        <main className="min-w-0 flex-1 px-3 py-5 sm:px-6 lg:px-8 lg:py-7">
          <div className="mx-auto max-w-5xl">{children}</div>
        </main>
      </div>
    </div>
  );
}

/** Page title block used by the list pages ("My Proposals", "Invoices"). */
export function PortalHeading({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-3xl font-bold tracking-tight text-gray-900">{title}</h1>
      <p className="mt-1 text-sm text-gray-500">{sub}</p>
    </div>
  );
}
