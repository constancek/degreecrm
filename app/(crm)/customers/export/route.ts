import { companyScope } from "@/lib/company-scope";
import { leadSourceOf } from "@/lib/customer-source";
import { formatPhone } from "@/lib/phone";
import { listCustomers } from "@/lib/services/customers";

const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The customer list as a CSV file (owner only): the same people and filters as the Customers page. */
export async function GET(req: Request) {
  const { user, current } = await companyScope();
  if (user.role !== "owner") return new Response("Only the owner can export customers.", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const rows = await listCustomers(user, { companyKind: current.kind, companyId: current.id, q: sp.get("q") ?? "", tag: sp.get("tag") ?? "" });
  const head = ["Name", "Email", "Phone", "Type", "Source", "Street", "Unit", "City", "State", "Zip", "Tags", "Customer since"];
  const lines = rows.map((c) => {
    const p = c.properties[0];
    return [c.name, c.email ?? "", c.phone ? formatPhone(c.phone) : "", c.type === "commercial" ? "Business" : "Homeowner", leadSourceOf(c.notes), p?.street ?? "", p?.unit ?? "", p?.city ?? "", p?.state ?? "", p?.zip ?? "", c.tags.join("; "), c.createdAt.toISOString().slice(0, 10)].map(cell).join(",");
  });
  const name = `${current.shortName.toLowerCase()}-customers-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response([head.join(","), ...lines].join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
