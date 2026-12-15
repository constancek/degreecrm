import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { businessExportRows } from "@/lib/services/businesses";
import { easternYmd } from "@/lib/services/dispatch";

/** Businesses -> Export (the list as filtered) or Bulk actions -> Export selected (`id`). */
export async function GET(req: Request) {
  const { user, current } = await companyScope();
  const sp = new URL(req.url).searchParams;
  const ids = sp.getAll("id");
  const today = easternYmd(new Date());
  const rows = await businessExportRows(user, current.id, { q: sp.get("q") ?? "", industry: sp.get("industry") ?? "", archived: sp.get("archived") === "1" || ids.length > 0, ...(ids.length ? { ids } : {}) }, today);
  return new Response(csv(rows), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="businesses-${today}.csv"`, "cache-control": "private, no-store" },
  });
}
