"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COMPANY_COOKIE } from "@/lib/company-scope";
import { canWorkIn } from "@/lib/services/actor";
import { requireOffice } from "@/lib/session";

/** Header switcher: remember the company on this browser and go to its home screen. */
export async function switchCompanyAction(companyId: string) {
  const user = await requireOffice();
  if (canWorkIn(user, companyId)) {
    (await cookies()).set(COMPANY_COOKIE, companyId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.E2E_AUTH !== "1", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect("/");
}
