import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { SelectAll } from "@/components/ui/select-all";
import { companyScope } from "@/lib/company-scope";
import { formatCents } from "@/lib/money";
import { CATALOG_SORTS, NO_CATEGORY, catalogCategories, catalogQuery, catalogRows, parseCatalogFilter, type CatalogFilter, type CatalogSort } from "@/lib/services/catalog";
import { catalogAction, deleteCatalogAction, duplicateCatalogAction, renameCategoryAction } from "../../quote-actions";
import { BULK_FORM, BulkBar } from "./bulk-bar";

export const metadata: Metadata = { title: "Products and services" };

type Item = Awaited<ReturnType<typeof catalogRows>>[number];
const UNITS = ["ea", "sq ft", "linear ft", "sq yd", "hour", "day", "job", "gallon", "box", "room"];

function Fields({ v }: { v?: Item }) {
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Name</span>
        <input name="name" className="input" required maxLength={200} defaultValue={v?.name} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="label">Category</span>
          <input name="category" className="input" list="product-categories" maxLength={60} defaultValue={v?.category} />
        </label>
        <label>
          <span className="label">SKU / barcode</span>
          <input name="sku" className="input" maxLength={60} defaultValue={v?.sku} />
        </label>
        <label>
          <span className="label">Manufacturer</span>
          <input name="manufacturer" className="input" maxLength={100} defaultValue={v?.manufacturer} />
        </label>
      </div>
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
          <input name="unit" className="input" list="product-units" maxLength={20} defaultValue={v?.unit ?? "ea"} />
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

function Filter({ name, label, value, options }: { name: string; label: string; value: string; options: [string, string][] }) {
  return (
    <label>
      <span className="label">{label}</span>
      <select name={name} className="input" defaultValue={value}>
        <option value="">All</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Th({ f, k, right }: { f: CatalogFilter; k: CatalogSort; right?: boolean }) {
  const on = f.sort === k;
  return (
    <th className={`px-4 py-3 font-medium whitespace-nowrap ${right ? "text-right" : ""}`} aria-sort={on ? (f.desc ? "descending" : "ascending") : undefined}>
      <Link href={`/quotes/products?${catalogQuery({ ...f, sort: k, desc: on && !f.desc })}`} className="hover:underline">
        {CATALOG_SORTS[k]}
        {on && <span aria-hidden> {f.desc ? "↓" : "↑"}</span>}
      </Link>
    </th>
  );
}

export default async function ProductsPage({ searchParams }: PageProps<"/quotes/products">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pricebook");
  const f = parseCatalogFilter(await searchParams);
  const [items, categories] = await Promise.all([catalogRows(user, current.id, f), catalogCategories(user, current.id)]);
  const query = catalogQuery(f);
  const filtered = !!(f.q || f.kind || f.category || f.taxable || f.status);
  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
        <Link href="/quotes" className="text-brand hover:underline">
          Proposals
        </Link>
        {" › "}Products / Services
      </nav>
      <datalist id="product-categories">
        {categories.map((c) => (
          <option key={c.name} value={c.name} />
        ))}
      </datalist>
      <datalist id="product-units">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Products / Services</h1>
        <FormDialog button="+ Add product / service" className="btn-primary" title="Add product or service" wide action={catalogAction.bind(null, current.id, null)}>
          <Fields />
        </FormDialog>
      </div>
      <form key={query.toString()} action="/quotes/products" aria-label="Filter products" className="flex flex-wrap items-end gap-3 border border-gray-200 bg-gray-50 p-3 text-sm [&_select.input]:w-auto">
        <Filter name="kind" label="Type" value={f.kind} options={[["product", "Product"], ["service", "Service"]]} />
        <Filter name="category" label="Category" value={f.category} options={[...categories.map((c): [string, string] => [c.name, c.name]), [NO_CATEGORY, "No category"]]} />
        <Filter name="taxable" label="Taxable" value={f.taxable} options={[["yes", "Yes"], ["no", "No"]]} />
        <Filter name="status" label="Status" value={f.status} options={[["active", "Active"], ["inactive", "Inactive"]]} />
        <label className="min-w-48 flex-1">
          <span className="label">Search</span>
          <input name="q" defaultValue={f.q} className="input" placeholder="Name, SKU, category or description" />
        </label>
        <button className="btn-primary">Search</button>
        {filtered && (
          <Link href="/quotes/products" className="btn-secondary">
            Clear
          </Link>
        )}
      </form>
      {categories.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Categories ({categories.length})</summary>
          <ul className="mt-2 max-w-lg divide-y border bg-white">
            {categories.map((c) => (
              <li key={c.name} aria-label={c.name} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>
                  {c.name} <span className="text-gray-500">({c.count})</span>
                </span>
                <FormDialog button="Rename" className="btn-secondary px-2 py-1 text-xs" title={`Rename ${c.name}`} action={renameCategoryAction.bind(null, current.id, c.name)}>
                  <label className="block">
                    <span className="label">Category name</span>
                    <input name="name" className="input" maxLength={60} defaultValue={c.name} />
                  </label>
                  <p className="text-sm text-gray-600">Using a name that exists joins the two. Leave it blank to remove the category from its items.</p>
                </FormDialog>
              </li>
            ))}
          </ul>
        </details>
      )}
      {items.length === 0 ? (
        <p className="border border-gray-200 bg-white p-6 text-center text-gray-600">{filtered ? "Nothing matches." : "No products or services yet. Add one here, or tick \"Save as a new product / service\" when adding a proposal line."}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <BulkBar companyId={current.id} />
            <div className="flex items-center gap-3 text-sm">
              <span data-testid="product-count">
                {items.length} {items.length === 1 ? "item" : "items"}
              </span>
              <a href={`/quotes/products/export?${query}`} className="btn-secondary">
                Export CSV
              </a>
            </div>
          </div>
          <div className="relative overflow-x-auto border border-gray-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="w-8 px-3 py-3">
                    <SelectAll label="Select all products" form={BULK_FORM} />
                  </th>
                  <Th f={f} k="name" />
                  <Th f={f} k="kind" />
                  <Th f={f} k="category" />
                  <Th f={f} k="sku" />
                  <Th f={f} k="unitCents" right />
                  <Th f={f} k="active" />
                  <Th f={f} k="taxable" />
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.map((i) => (
                  <tr key={i.id} className={i.active ? "" : "text-gray-500"}>
                    <td className="px-3 py-3">
                      <input type="checkbox" name="id" value={i.id} form={BULK_FORM} aria-label={`Select ${i.name}`} />
                    </td>
                    <td className="min-w-48 px-4 py-3">
                      <span className="font-medium">{i.name}</span>
                      {i.manufacturer && <span className="block text-xs text-gray-500">{i.manufacturer}</span>}
                      {i.description && <span className="block max-w-md truncate text-xs text-gray-500">{i.description}</span>}
                    </td>
                    <td className="px-4 py-3">{i.kind === "product" ? "Product" : "Service"}</td>
                    <td className="px-4 py-3">{i.category}</td>
                    <td className="px-4 py-3">{i.sku}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                      {formatCents(i.unitCents, { cents: true })}
                      <span className="text-gray-500"> / {i.unit}</span>
                    </td>
                    <td className="px-4 py-3">{i.active ? "Active" : "Inactive"}</td>
                    <td className="px-4 py-3">{i.taxable ? "Yes" : "No"}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${i.name}`} wide action={catalogAction.bind(null, current.id, i.id)}>
                          <Fields v={i} />
                        </FormDialog>
                        <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Duplicate ${i.name}`} action={duplicateCatalogAction.bind(null, current.id, i.id)}>
                          Duplicate
                        </ActionButton>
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
        </>
      )}
    </div>
  );
}
