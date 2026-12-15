// Host-based routing (SPEC.md "Domains"): app. serves the CRM, go. serves client pages only.

export type Site = "app" | "client" | "unknown";

export function hostnameOf(hostHeader: string | null | undefined): string {
  return (hostHeader ?? "").toLowerCase().replace(/:\d+$/, "");
}

export function classifySite(
  hostname: string,
  env: { APP_HOST?: string; CLIENT_HOST?: string; CLIENT_HOST_OLD?: string } = {
    APP_HOST: process.env.APP_HOST,
    CLIENT_HOST: process.env.CLIENT_HOST,
    CLIENT_HOST_OLD: process.env.CLIENT_HOST_OLD,
  },
): Site {
  const app = env.APP_HOST?.toLowerCase();
  const client = env.CLIENT_HOST?.toLowerCase();
  if (client && hostname === client) return "client";
  // Earlier client hosts (comma list) keep serving links that were already sent; new links use CLIENT_HOST.
  const old = (env.CLIENT_HOST_OLD ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (old.includes(hostname)) return "client";
  if (app && hostname === app) return "app";
  // Vercel preview / default deployment URLs act as the CRM.
  if (hostname.endsWith(".vercel.app")) return "app";
  return "unknown";
}

/** Paths the client host (go.) may serve. Everything else 404s there. */
export function isClientPath(pathname: string): boolean {
  return (
    pathname.startsWith("/p/") ||
    pathname.startsWith("/terms/") ||
    // Crew paperwork, by private link.
    pathname.startsWith("/onboard/") ||
    pathname.startsWith("/api/onboard/") ||
    // Remodel invoices, by private link.
    pathname.startsWith("/i/") ||
    // Bulldog customer statements, by private link.
    pathname.startsWith("/s/") ||
    // Remodel proposals, by private link.
    pathname.startsWith("/q/") ||
    // Remodel change orders, by private link.
    pathname.startsWith("/co/") ||
    // Crew work orders, by private link (no prices, no customer contact details).
    pathname.startsWith("/wo/") ||
    // Remodel customer portal, by private link.
    pathname.startsWith("/portal/") ||
    // Email preferences (unsubscribe), by private link; drip email open tracking.
    pathname.startsWith("/u/") ||
    pathname.startsWith("/o/") ||
    pathname === "/book" ||
    // Bulldog booking forms: /book/<slug>, with their own privacy and terms pages.
    pathname.startsWith("/book/") ||
    pathname === "/privacy" ||
    pathname === "/terms-of-service" ||
    pathname.startsWith("/brand/") ||
    // Tab icons.
    pathname.startsWith("/icons/") ||
    // Test-only stand-ins (404 unless MOCK_INTEGRATIONS=1).
    pathname.startsWith("/api/dev/") ||
    pathname === "/robots.txt" ||
    // Uptime check for the status page.
    pathname === "/api/health"
  );
}
