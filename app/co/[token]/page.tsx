import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import Link from "next/link";
import { changeOrderByToken, clientChangeOrder, markChangeOrderViewed } from "@/lib/services/change-orders";
import { CustomerChangeOrder } from "./co-client";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Change order | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

/** A customer's change order, by private link. Shows nothing for pending (unsent) ones or unknown links. */
export default async function CustomerChangeOrderPage({ params }: PageProps<"/co/[token]">) {
  const { token } = await params;
  const c = await changeOrderByToken(token);
  if (!c) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that change order</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office to send it again.</p>
      </main>
    );
  }
  await markChangeOrderViewed(c.id);
  return (
    <div className="min-h-screen bg-gray-100">
      <main className="mx-auto w-full max-w-3xl space-y-3 p-4 sm:py-8">
        <CustomerChangeOrder c={await clientChangeOrder(c)} token={token} />
        {c.quote.status === "accepted" && (
          <p className="text-center text-sm">
            <Link href={`/q/${c.quote.token}`} className="text-gray-700 underline">
              See your approved proposal and all its change orders
            </Link>
          </p>
        )}
      </main>
    </div>
  );
}
