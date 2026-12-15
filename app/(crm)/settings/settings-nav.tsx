"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { sectionHref, sectionsFor } from "./sections";

/** Second left menu for Settings: a column on wide screens, a scrolling row on phones. */
export function SettingsNav({ isOwner }: { isOwner: boolean }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const items = sectionsFor(isOwner);
  const fromLinks = sp.get("calendar") || sp.get("quickbooks") ? "connections" : null;
  const active =
    pathname === "/settings/texts" ? "texts" : pathname.startsWith("/settings/booking/") ? "booking" : (items.find((s) => s.key === sp.get("section"))?.key ?? fromLinks ?? items[0]!.key);
  return (
    <nav aria-label="Settings sections" className="md:w-56 md:shrink-0">
      <ul className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
        {items.map((s) => (
          <li key={s.key} className="shrink-0">
            <Link
              href={sectionHref(s)}
              aria-current={active === s.key ? "page" : undefined}
              className={`block rounded-lg px-3 py-2 text-sm whitespace-nowrap ${active === s.key ? "bg-brand/10 font-medium text-brand" : "text-gray-700 hover:bg-gray-100"}`}
            >
              {s.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
