import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { formatCents } from "@/lib/money";
import { listCatalog } from "@/lib/services/quotes";
import { catalogAction, deleteCatalogAction } from "../../quote-actions";

export const metadata: Metadata = { title: "Products and services" };

function Fields({ v }: { v?: { name: string; description: string; unit: string; unitCents: number; taxable: boolean; active: boolean; kind: string } }) {
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Name</span>
        <input name="name" className="input" required maxLength={200} defaultValue={v?.name} />
      </label>
      <div className="grid gap-3 sm:grid-cols-4">
        <label>
          <span className="label">Item type</span>
          <select name="kind" className="input" defaultValue={v?.kind ?? "service"}>
            <option value="service">Service</option>
            <option value="product">Product</option>
          </select>
        </label>
        <label>
          <span className="label">Price ($)</span>
          <input name="price" className="input" inputMode="decimal" defaultValue={v ? (v.unitCents / 100).toFixed(2) : ""} />
        </label>
        <label>
          <span className="label">Unit</span>
          <input name="unit" className="input" maxLength={20} defaultValue={v?.unit ?? "ea"} />
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" name="taxable" defaultChecked={v?.taxable ?? true} /> Taxable
        </label>
      </div>
      <label className="block">
        <span className="label">Description (scope of work)</span>
        <textarea name="description" className="input" rows={8} maxLength={20_000} defaultValue={v?.description} />
      </label>
      {v && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={v.active} /> Active (shows when adding a proposal line)
        </label>
      )}
    </div>
  );
}

export default async function ProductsPage({ searchParams }: PageProps<"/quotes/products">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pricebook");
  const q = String((await searchParams).q ?? "");
  const items = await listCatalog(user, current.id, { all: true, q });
  return (
    <div className="w-full max-w-5xl space-y-5 p-4 sm:p-6">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
        <Link href="/quotes" className="text-brand hover:underline">
          Proposals
        </Link>
        {" › "}Products / Services
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Products / Services</h1>
        <FormDialog button="+ Add product / service" className="btn-primary" title="Add product or service" wide action={catalogAction.bind(null, current.id, null)}>
          <Fields />
        </FormDialog>
      </div>
      <form className="flex gap-2" action="/quotes/products">
        <input name="q" defaultValue={q} className="input max-w-sm" placeholder="Search products and services" aria-label="Search products and services" />
        <button className="btn-secondary">Search</button>
      </form>
      {items.length === 0 ? (
        <p className="rounded-lg border border-gray-200 bg-white p-6 text-center text-gray-600">{q ? "Nothing matches." : "No products or services yet. Add one here, or tick \"Save as a new product / service\" when adding a proposal line."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 text-right font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Unit</th>
                <th className="px-4 py-3 font-medium">Tax</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.map((i) => (
                <tr key={i.id} className={i.active ? "" : "text-gray-400"}>
                  <td className="px-4 py-3">
                    <span className="font-medium">{i.name}</span>
                    <span className="ml-2 text-xs text-gray-500">{i.kind === "product" ? "Product" : "Service"}</span>
                    {!i.active && <span className="ml-2 text-xs">(inactive)</span>}
                    {i.description && <span className="block max-w-xl truncate text-xs text-gray-500">{i.description}</span>}
                  </td>
                  <td className="px-4 py-3 text-right">{formatCents(i.unitCents, { cents: true })}</td>
                  <td className="px-4 py-3">{i.unit}</td>
                  <td className="px-4 py-3">{i.taxable ? "Taxable" : "No tax"}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${i.name}`} wide action={catalogAction.bind(null, current.id, i.id)}>
                        <Fields v={i} />
                      </FormDialog>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Delete "${i.name}"? Proposals that used it keep their lines.`} action={deleteCatalogAction.bind(null, current.id, i.id)}>
                        Delete
                      </ActionButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
