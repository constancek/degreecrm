import { formatPhone } from "@/lib/phone";

export type PortalLinks = { company: string; phone: string; portal: string; booking: string | null; preferences: string; website: string; reviewUrl: string; socials: { label: string; href: string }[] };

/** The customer's menu (DripJobs portal menu): on the portal and on their proposals while the portal is open. */
export function PortalMenu({ links: l }: { links: PortalLinks }) {
  const item = "block px-4 py-3 text-sm hover:bg-paper-2";
  const out = { target: "_blank", rel: "noreferrer" } as const;
  return (
    <div className="flex items-center justify-between gap-3 border border-ink bg-plate px-4 py-2">
      <span className="min-w-0 truncate text-sm font-semibold">{l.company}</span>
      <div className="flex shrink-0 items-center gap-2">
        {l.phone && (
          <a href={`tel:${l.phone}`} aria-label={`Call ${formatPhone(l.phone)}`} className="btn-secondary min-h-11">
            Call
          </a>
        )}
        <details className="relative">
          <summary className="btn-secondary min-h-11 cursor-pointer list-none [&::-webkit-details-marker]:hidden">Menu</summary>
          <nav aria-label="Your menu" className="absolute right-0 z-20 mt-1 w-64 divide-y divide-rule border border-ink bg-plate shadow-lg">
            <a href={`${l.portal}#proposals`} className={item}>
              My proposals
            </a>
            <a href={`${l.portal}#invoices`} className={item}>
              My invoices
            </a>
            {l.booking && (
              <a href={l.booking} className={item}>
                Request appointment
              </a>
            )}
            <a href={l.preferences} className={item}>
              Email settings
            </a>
            {l.website && (
              <a href={l.website} {...out} className={item}>
                Visit website
              </a>
            )}
            {l.reviewUrl && (
              <a href={l.reviewUrl} {...out} className={item}>
                Leave a review
              </a>
            )}
            {l.socials.map((s) => (
              <a key={s.label} href={s.href} {...out} className={item}>
                {s.label}
              </a>
            ))}
          </nav>
        </details>
      </div>
    </div>
  );
}
