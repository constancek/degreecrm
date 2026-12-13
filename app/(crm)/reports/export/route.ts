import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { reportRange } from "@/lib/report-range";
import { officeRoute } from "@/lib/server/office-route";
import { ValidationError } from "@/lib/services/actor";
import { easternYmd } from "@/lib/services/dispatch";
import { jobReport, moneyIn, owedReport } from "@/lib/services/reports";

const usd = (c: number) => (c / 100).toFixed(2);

/** One report as a spreadsheet: ?what=payments | owed | jobs, with the page's dates. */
export async function GET(req: Request) {
  return officeRoute(async (user) => {
    const q = Object.fromEntries(new URL(req.url).searchParams);
    const { current } = await companyScope();
    const d = reportRange(q, easternYmd(new Date()));
    let rows: (string | number)[][];
    if (q.what === "payments") rows = [["Date", "Customer", "For", "Method", "Amount"], ...(await moneyIn(user, current.id, d)).map((r) => [r.date, r.who, r.what, r.method, usd(r.amountCents)])];
    else if (q.what === "owed") rows = [["Customer", "For", "Due", "Days late", "Owed"], ...(await owedReport(user, current.id)).rows.map((r) => [r.who, r.what, r.dueOn, r.daysLate, usd(r.amountCents)])];
    else if (q.what === "jobs") rows = [["Finished", "Number", "Job", "Customer", "Price", "Materials", "Crew", "Other costs", "Profit"], ...(await jobReport(user, current.id, d)).rows.map((r) => [r.finishedOn, r.number, r.name, r.customer, usd(r.priceCents), usd(r.materialsCents), usd(r.laborCents), usd(r.otherCents), usd(r.profitCents)])];
    else throw new ValidationError("Pick a report");
    const dates = q.what === "owed" ? easternYmd(new Date()) : `${d.from} to ${d.to}`;
    return new Response(csv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${current.shortName} ${q.what} ${dates}.csv"`, "cache-control": "private, no-store" } });
  });
}
