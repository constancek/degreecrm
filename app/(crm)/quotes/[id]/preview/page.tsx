import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QuoteDocument } from "@/components/quotes/quote-document";
import { NotFoundError } from "@/lib/services/actor";
import { clientQuote, getQuote } from "@/lib/services/quotes";
import { requireOffice } from "@/lib/session";

export const metadata: Metadata = { title: "Customer view" };

/** What the customer will see, without the approve buttons. */
export default async function QuotePreviewPage({ params }: PageProps<"/quotes/[id]/preview">) {
  const user = await requireOffice();
  const { id } = await params;
  const q = await getQuote(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  return (
    <div className="w-full bg-gray-100">
      <div className="mx-auto max-w-4xl p-4 sm:py-6">
        <p className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          <span>Customer view of {q.number}{q.status === "draft" ? " (draft: the customer can't open it until you send it)" : ""}.</span>
          <Link href={`/quotes/${id}`} className="font-medium text-brand hover:underline">
            Back to the builder
          </Link>
        </p>
        <QuoteDocument q={clientQuote(q, { preview: true })} base={`/quotes/${id}`} preview />
      </div>
    </div>
  );
}
