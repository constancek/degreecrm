"use client";

// "Payment Requested" (DripJobs-style banner on the customer's invoice): Pay with Card, Pay with Bank, Pay with Other.
// Card and bank open the Pay box on that method (Stripe); Other shows how else to pay and lets the customer tell us.

import { useEffect, useState } from "react";
import { IconBank, IconBell, IconCard, IconInvoice } from "@/components/portal/icons";
import { PayAnotherWay } from "@/components/payments/pay-another-way";
import { PayBox, type PayChoicesView } from "@/components/payments/pay-box";
import { Modal } from "@/lib/client/modal";
import { formatCents } from "@/lib/money";
import type { OnlineMethod } from "@/lib/payment-options";

type Result = { error?: string; ok?: string } | undefined;
type Act = (prev: Result, fd: FormData) => Promise<Result>;

export function PaymentRequest({ dueCents, choices, pay, offline, offlineRequested }: { dueCents: number; choices: PayChoicesView; pay: Act; offline?: Act; offlineRequested: boolean }) {
  const [open, setOpen] = useState<"" | OnlineMethod | "other">("");
  // Once they've told us they'll pay another way, the dialog has done its job.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- closes the dialog after the server says so
    if (offlineRequested) setOpen((o) => (o === "other" ? "" : o));
  }, [offlineRequested]);
  const has = (m: OnlineMethod) => choices.methods.some((x) => x.method === m);
  const other = Boolean(choices.alt) || Boolean(offline && !offlineRequested);
  const btn = "flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-orange-600 shadow-sm hover:bg-orange-50";
  return (
    <>
      <section aria-label="Payment requested" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 px-5 py-4 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-white/25">
            <IconBell className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Payment Requested</p>
            <p className="text-sm text-white/90">A payment of {formatCents(dueCents, { cents: true })} is due</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {has("card") && (
            <button type="button" className={btn} onClick={() => setOpen("card")}>
              <IconCard /> Pay with Card
            </button>
          )}
          {has("ach") && (
            <button type="button" className={btn} onClick={() => setOpen("ach")}>
              <IconBank /> Pay with Bank
            </button>
          )}
          {other && (
            <button type="button" className={btn} onClick={() => setOpen("other")}>
              <IconInvoice /> Pay with Other
            </button>
          )}
        </div>
      </section>
      {(open === "card" || open === "ach") && (
        <Modal title="Pay this invoice" onClose={() => setOpen("")}>
          <div className="mt-3">
            <PayBox title="Pay this invoice" choices={{ ...choices, alt: null }} action={pay} method={open} amountCents={dueCents} bare />
          </div>
        </Modal>
      )}
      {open === "other" && (
        <Modal title={choices.alt?.label || "Pay with Other"} onClose={() => setOpen("")}>
          <div className="mt-3 space-y-3">
            {choices.alt && <p className="text-sm whitespace-pre-line text-gray-700">{choices.alt.text}</p>}
            {offline && !offlineRequested && <PayAnotherWay label="I'll pay another way" action={offline} />}
          </div>
        </Modal>
      )}
    </>
  );
}
