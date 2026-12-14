import "server-only";
import { companyScope } from "@/lib/company-scope";
import { photoCompanies } from "@/lib/services/photos";
import { requireUser } from "@/lib/session";

/** The company photos are taken for and listed in: the one picked in the menu, or Degree for techs (no switcher). */
export async function photoCompany() {
  const user = await requireUser();
  if (user.role !== "tech") {
    const { current } = await companyScope();
    return { user, company: { id: current.id, name: current.name, kind: current.kind } };
  }
  const company = (await photoCompanies(user))[0];
  if (!company) throw new Error("No service company");
  return { user, company };
}
