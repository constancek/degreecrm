import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { pickJobColumns } from "@/lib/jobs-list";
import { easternYmd } from "@/lib/services/dispatch";
import { jobsExportRows } from "@/lib/services/jobs-list";
import { jobFiltersFrom, listSavedViews } from "@/lib/services/sales-list";

/** Jobs List -> Export CSV (the list as filtered) or Bulk actions -> Export selected (`id`), with the columns on screen. */
export async function GET(req: Request) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel" || user.role === "tech") return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const { filters } = jobFiltersFrom(Object.fromEntries(sp), await listSavedViews(user, current.id, "job_filters"));
  const rows = await jobsExportRows(user, current.id, filters, pickJobColumns(sp.get("cols") ?? undefined), sp.getAll("id"));
  return new Response(csv(rows), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="jobs-list-${easternYmd(new Date())}.csv"`, "cache-control": "private, no-store" },
  });
}
