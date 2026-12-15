import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { pickColumns } from "@/lib/sales-list";
import { easternYmd } from "@/lib/services/dispatch";
import { filtersFrom, listSavedViews, salesExportRows } from "@/lib/services/sales-list";

/** Sales List -> Export CSV (the list as filtered) or Bulk actions -> Export selected (`id`), with the columns on screen. */
export async function GET(req: Request) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const params = Object.fromEntries(sp);
  const { filters } = filtersFrom(params, await listSavedViews(user, current.id, "sales_filters"));
  const rows = await salesExportRows(user, current.id, filters, pickColumns(sp.get("cols") ?? undefined), sp.getAll("id"));
  return new Response(csv(rows), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sales-list-${easternYmd(new Date())}.csv"`, "cache-control": "private, no-store" },
  });
}
