import type { Metadata } from "next";
import { clientQuote, markQuoteViewed, quoteByToken } from "@/lib/services/quotes";
import { CustomerQuote } from "./quote-client";

export const metadata: Metadata = { title: "Proposal", referrer: "no-referrer" };

/** A customer's proposal, by private link. Shows nothing for drafts or unknown links. */
export default async function CustomerQuotePage({ params }: PageProps<"/q/[token]">) {
  const { token } = await params;
  const q = await quoteByToken(token);
  if (!q) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that proposal</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office to send it again.</p>
      </main>
    );
  }
  await markQuoteViewed(q.id);
  return (
    <div className="min-h-screen bg-gray-100">
      <main className="mx-auto w-full max-w-4xl p-4 sm:py-8">
        <CustomerQuote q={clientQuote(q)} token={token} />
      </main>
    </div>
  );
}
