import { companyScope } from "@/lib/company-scope";
import { csv } from "@/lib/csv";
import { CONTACT_KIND_LABEL, contactKindOf, customerSource } from "@/lib/customer-source";
import { formatPhone } from "@/lib/phone";
import { customerBalances, listCustomers } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";

/** The customer list as a CSV file (owner only): the same people and filters as the Customers page, or the ticked rows (`id`). */
export async function GET(req: Request) {
  const { user, current } = await companyScope();
  if (user.role !== "owner") return new Response("Only the owner can export customers.", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const ids = sp.getAll("id");
  const rows = await listCustomers(user, {
    companyKind: current.kind,
    companyId: current.id,
    q: sp.get("q") ?? "",
    tag: sp.get("tag") ?? "",
    kind: sp.get("kind") ?? "",
    source: sp.get("source") ?? "",
    ownerId: sp.get("owner") ?? "",
    archived: sp.get("archived") === "1" || ids.length > 0,
    withBusiness: sp.get("business") === "1" && !ids.length,
    status: ids.length ? undefined : sp.get("status") ?? undefined,
    ...(ids.length ? { ids } : {}),
  });
  const today = easternYmd(new Date());
  const balances = await customerBalances(user, current.id, rows.map((r) => r.id), today);
  const head = ["Name", "Email", "Phone", "Type", "Source", "Street", "Unit", "City", "State", "Zip", "Business", "Salesperson", "Website", "Tags", "Balance", "Customer since", "Archived"];
  const body = rows.map((c) => {
    const p = c.properties[0];
    return [c.name, c.email ?? "", c.phone ? formatPhone(c.phone) : "", CONTACT_KIND_LABEL[contactKindOf(c)], customerSource(c), p?.street ?? "", p?.unit ?? "", p?.city ?? "", p?.state ?? "", p?.zip ?? "", c.business ? c.business.dba || c.business.legalName : "", c.owner?.name ?? "", c.website, c.tags.join("; "), ((balances.get(c.id) ?? 0) / 100).toFixed(2), c.createdAt.toISOString().slice(0, 10), c.archivedAt ? "Yes" : ""];
  });
  const name = `${current.shortName.toLowerCase()}-customers-${today}.csv`;
  return new Response(csv([head, ...body]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
