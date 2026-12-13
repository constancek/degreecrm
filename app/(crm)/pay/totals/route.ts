import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { officeRoute } from "@/lib/server/office-route";
import { ForbiddenError, ValidationError } from "@/lib/services/actor";
import { yearTotals } from "@/lib/services/work";

/** The year's crew totals for the accountant. Last four of the SSN/EIN only; full numbers are on each W-9 PDF. */
export async function GET(req: Request) {
  return officeRoute(async (user) => {
    if (user.role !== "owner") throw new ForbiddenError();
    const year = Number(new URL(req.url).searchParams.get("year"));
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new ValidationError("Pick a year");
    const { current } = await companyScope();
    const rows = await yearTotals(user, current.id, year);
    const body = csv([
      ["Name", "Legal name on W-9", "Business name", "Street", "City", "State", "ZIP", "Number type", "Number ending", `Paid ${year}`, "1099-NEC"],
      ...rows.map((r) => [r.name, r.w9?.legalName ?? "W-9 MISSING", r.w9?.businessName ?? "", r.w9?.street ?? "", r.w9?.city ?? "", r.w9?.state ?? "", r.w9?.zip ?? "", r.w9?.tinType.toUpperCase() ?? "", r.w9?.tinLast4 ?? "", (r.totalCents / 100).toFixed(2), r.needs1099 ? "Yes" : r.corporation ? "No (corporation)" : "Under threshold"]),
    ]);
    return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${current.shortName} crew pay ${year}.csv"`, "cache-control": "private, no-store" } });
  });
}
