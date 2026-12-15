import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { officeRoute } from "@/lib/server/office-route";
import { catalogRows, parseCatalogFilter } from "@/lib/services/catalog";
import { easternYmd } from "@/lib/services/dispatch";

/** Products and services as a spreadsheet: the page's filters, or the ticked rows (`id`). */
export async function GET(req: Request) {
  return officeRoute(async (user) => {
    const sp = new URL(req.url).searchParams;
    const { current } = await companyScope();
    const rows = await catalogRows(user, current.id, parseCatalogFilter(Object.fromEntries(sp)), sp.getAll("id"));
    const body = csv([
      ["Name", "Type", "Category", "SKU", "Manufacturer", "Price", "Unit", "Taxable", "Status", "Description"],
      ...rows.map((i) => [i.name, i.kind === "product" ? "Product" : "Service", i.category, i.sku, i.manufacturer, (i.unitCents / 100).toFixed(2), i.unit, i.taxable ? "Yes" : "No", i.active ? "Active" : "Inactive", i.description]),
    ]);
    return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="products-${easternYmd(new Date())}.csv"`, "cache-control": "private, no-store" } });
  });
}
