import type { Metadata } from "next";
import Link from "next/link";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { vendorSummary } from "@/lib/services/purchase-orders";

export const metadata: Metadata = { title: "Vendors" };

export default async function VendorsPage() {
  const { user, current } = await companyScope();
  const rows = await vendorSummary(user, current.id);
  const spent = rows.reduce((s, r) => s + r.materialsCents + r.otherCostsCents, 0);
  const unpaid = rows.reduce((s, r) => s + r.unpaidCents, 0);

  return (
    <div className="mx-auto w-full max-w-5xl p-4">
      <Link href="/purchase-orders" className="text-sm text-gray-600 underline">
        ← Purchase orders
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Vendors</h1>
      <p className="text-sm text-gray-600">
        What {current.shortName} has spent with each vendor, from purchase orders and other job costs. A vendor appears here once its name is on one of those.
      </p>
      {rows.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">No vendors yet. Type a vendor on a purchase order or a job cost and it shows up here.</p>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">Vendor</th>
                <th className="px-4 py-2 text-right font-medium">Orders</th>
                <th className="px-4 py-2 text-right font-medium">Open</th>
                <th className="px-4 py-2 text-right font-medium">Materials</th>
                <th className="px-4 py-2 text-right font-medium">Other costs</th>
                <th className="px-4 py-2 text-right font-medium">Unpaid</th>
                <th className="px-4 py-2 font-medium">Last</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.name.toLowerCase()}>
                  <td className="px-4 py-2 font-medium">
                    {r.orders > 0 ? (
                      <Link href={`/purchase-orders?show=all&q=${encodeURIComponent(r.name)}`} className="text-blue-700 hover:underline">
                        {r.name}
                      </Link>
                    ) : (
                      r.name
                    )}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.orders}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.openOrders || ""}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatCents(r.materialsCents)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.otherCostsCents ? formatCents(r.otherCostsCents) : ""}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${r.unpaidCents ? "text-red-700" : ""}`}>{r.unpaidCents ? formatCents(r.unpaidCents) : ""}</td>
                  <td className="px-4 py-2 text-gray-600">{r.lastOn ? formatYmd(r.lastOn) : ""}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t font-medium">
              <tr>
                <td className="px-4 py-2" colSpan={3}>
                  Total
                </td>
                <td className="px-4 py-2 text-right tabular-nums" colSpan={2}>
                  {formatCents(spent)} spent
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{unpaid ? formatCents(unpaid) : ""}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
