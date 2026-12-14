import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangeOrderDocument } from "@/components/quotes/change-order-document";
import { requireOffice } from "@/lib/session";
import { NotFoundError } from "@/lib/services/actor";
import { clientChangeOrder, getChangeOrder } from "@/lib/services/change-orders";

export const metadata: Metadata = { title: "Change order preview" };

/** What the customer sees, without the Approve button. */
export default async function ChangeOrderPreview({ params }: PageProps<"/change-orders/[id]/preview">) {
  const user = await requireOffice();
  const { id } = await params;
  const c = await getChangeOrder(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  return (
    <div className="w-full max-w-3xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`/change-orders/${id}`} className="text-sm text-brand hover:underline">
          ← Back to {c.number}
        </Link>
        <p className="rounded-md bg-blue-50 px-3 py-1 text-sm text-blue-900">Customer view (preview)</p>
      </div>
      <ChangeOrderDocument c={await clientChangeOrder(c)} base={`/change-orders/${id}`} />
    </div>
  );
}
