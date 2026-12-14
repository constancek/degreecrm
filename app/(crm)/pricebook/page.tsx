import type { Metadata } from "next";
import Link from "next/link";
import { requireServiceOffice } from "@/lib/session";
import { listPriceBook } from "@/lib/services/pricebook";
import { PriceBookEditor } from "./pricebook-editor";
import { PriceBookTools } from "./pricebook-tools";

export const metadata: Metadata = { title: "Price book" };

export default async function PriceBookPage({ searchParams }: PageProps<"/pricebook">) {
  const user = await requireServiceOffice();
  const { inactive } = await searchParams;
  const items = await listPriceBook({ includeInactive: inactive === "1" });
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Price book</h1>
        <Link href="/estimate-templates" className="btn-secondary">
          Estimate templates
        </Link>
      </div>
      <p className="mt-1 text-sm text-gray-600">
        Claude builds proposals only from these items and never invents prices. Anything missing is flagged &ldquo;needs
        price&rdquo; in the draft.
      </p>
      {user.role === "owner" && <PriceBookTools />}
      <PriceBookEditor
        canEdit={user.role === "owner"}
        showInactive={inactive === "1"}
        items={items.map((i) => ({
          id: i.id,
          trade: i.trade,
          category: i.category,
          name: i.name,
          description: i.description ?? "",
          sku: i.sku ?? "",
          unit: i.unit,
          costCents: i.costCents,
          priceCents: i.priceCents,
          active: i.active,
        }))}
      />
    </div>
  );
}
