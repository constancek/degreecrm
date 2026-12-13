import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TextThread } from "@/components/ops/ops-forms";
import { formatPhone } from "@/lib/phone";
import { NotFoundError } from "@/lib/services/actor";
import { conversation } from "@/lib/services/text-inbox";
import { requireServiceOffice } from "@/lib/session";
import { replyTextAction } from "../../ops-actions";
import { KeepFresh, MarkRead } from "../live";

export const metadata: Metadata = { title: "Texts" };

export default async function ConversationPage({ params }: PageProps<"/texts/[id]">) {
  const user = await requireServiceOffice();
  const { customer, lead, messages } = await conversation(user, (await params).id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const newest = messages.filter((m) => m.direction === "in").at(-1);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4">
      <KeepFresh />
      {newest && <MarkRead customerId={customer.id} upTo={newest.at} />}
      <div>
        <Link href="/texts" className="text-sm text-brand hover:underline">
          ← Texts
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{customer.name}</h1>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {customer.phone && (
            <a href={`tel:${customer.phone}`} className="text-brand underline">
              {formatPhone(customer.phone)}
            </a>
          )}
          <Link href={`/customers/${customer.id}`} className="text-brand underline">
            Customer page
          </Link>
          {lead && (
            <Link href={`/leads/${lead.id}`} className="text-brand underline">
              Lead: {lead.title}
            </Link>
          )}
        </p>
      </div>
      <section className="card p-4" aria-label="Conversation">
        <TextThread tall send={replyTextAction.bind(null, customer.id)} messages={messages} canText={Boolean(customer.phone) && !customer.smsOptOut} reason={!customer.phone ? "no phone number" : "customer opted out (replied STOP)"} />
      </section>
    </div>
  );
}
