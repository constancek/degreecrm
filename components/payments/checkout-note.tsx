import { formatCents } from "@/lib/money";

/** The line the customer sees when they come back from Stripe. */
export function CheckoutNote({ outcome }: { outcome: { status: string; amountCents: number; feeCents: number; method: string; receiptSent?: boolean } }) {
  const amount = formatCents(outcome.amountCents + outcome.feeCents, { cents: true });
  if (outcome.status === "paid")
    return (
      <p role="status" className="rounded-md bg-emerald-50 p-3 font-medium text-emerald-900">
        Thank you! Your payment of {amount} went through.{outcome.receiptSent ? " A receipt is on its way by email." : ""}
      </p>
    );
  if (outcome.status === "processing" || outcome.status === "recording")
    return (
      <p role="status" className="rounded-md bg-sky-50 p-3 font-medium text-sky-900">
        Thank you! Your bank payment of {amount} is on its way. Bank payments take a few business days to clear.
      </p>
    );
  if (outcome.status === "failed")
    return (
      <p role="status" className="rounded-md bg-rose-50 p-3 font-medium text-rose-900">
        Your bank payment of {amount} didn&apos;t go through. Please try again or contact us.
      </p>
    );
  return (
    <p role="status" className="rounded-md bg-gray-100 p-3 font-medium">
      The payment wasn&apos;t finished, so nothing was charged. You can try again below.
    </p>
  );
}
