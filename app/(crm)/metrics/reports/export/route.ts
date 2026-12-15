import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { REPORTS, isReport, parseReport } from "@/lib/metrics";
import { officeRoute } from "@/lib/server/office-route";
import { ValidationError } from "@/lib/services/actor";
import { easternYmd } from "@/lib/services/dispatch";
import { reportExport } from "@/lib/services/metrics";

/** One sales report as a spreadsheet, with the page's filters. */
export async function GET(req: Request) {
  return officeRoute(async (user) => {
    const sp = Object.fromEntries(new URL(req.url).searchParams);
    const { current } = await companyScope();
    if (!isReport(sp.report ?? "")) throw new ValidationError("Pick a report");
    const key = sp.report as keyof typeof REPORTS;
    const today = easternYmd(new Date());
    const rows = await reportExport(user, current.id, key, parseReport(key, sp, today));
    return new Response(csv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${current.shortName} ${REPORTS[key].label} ${today}.csv"`, "cache-control": "private, no-store" } });
  });
}
