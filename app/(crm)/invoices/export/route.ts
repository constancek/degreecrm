import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { easternYmd } from "@/lib/services/dispatch";
import { invoiceExportRows } from "@/lib/services/invoices";
import { invoiceListOptions } from "../list-options";

/** Invoices -> Actions -> Export invoices: the list as filtered on the page. */
export async function GET(req: Request) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") return new Response("Not found", { status: 404 });
  const opts = invoiceListOptions(Object.fromEntries(new URL(req.url).searchParams));
  const body = csv(await invoiceExportRows(user, { companyId: current.id, ...opts }));
  return new Response(body, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="invoices-${easternYmd(new Date())}.csv"`, "cache-control": "private, no-store" },
  });
}
