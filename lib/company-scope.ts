import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { listCompanies } from "@/lib/services/companies";
import { requireOffice } from "@/lib/session";

export const COMPANY_COOKIE = "company";

/** The company picked in the header (a per-browser cookie) and the ones this person can switch to. */
export const companyScope = cache(async () => {
  const user = await requireOffice();
  const companies = await listCompanies(user);
  const picked = (await cookies()).get(COMPANY_COOKIE)?.value;
  const current = companies.find((c) => c.id === picked) ?? companies[0];
  // An office user whose companies were all removed: nothing to show them but their account page.
  if (!current) redirect("/settings");
  return { user, companies, current };
});
