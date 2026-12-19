// Pieces shared by the portal's own pages.

import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";

export const portalMetadata = (title: string): Metadata => ({ title: { absolute: `${title} | Bulldog Remodel Group` }, referrer: "no-referrer", robots: { index: false }, icons: iconsFor("remodel") });

export function PortalNotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
      <h1 className="text-xl font-semibold">We can&apos;t find that page</h1>
      <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office for a new one.</p>
    </main>
  );
}

/** A status pill (uppercase, like DripJobs). */
export function Pill({ label, tone, dot }: { label: string; tone: string; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase ${tone}`}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {label}
    </span>
  );
}
