"use client";

import { QuoteDocument } from "@/components/quotes/quote-document";
import type { ProposalBrand } from "@/lib/company-look";
import type { ClientChangeOrder, ClientQuote } from "@/lib/quote-math";
import { ApproveChangeOrderButton } from "@/components/quotes/change-order-document";
import { acceptChangeOrderOnQuoteAction, acceptQuoteAction, changesQuoteAction, rejectQuoteAction } from "./actions";

export function ApproveOnProposal({ c, token, changeToken }: { c: ClientChangeOrder; token: string; changeToken: string }) {
  return <ApproveChangeOrderButton c={c} accept={(v) => acceptChangeOrderOnQuoteAction(token, changeToken, v)} />;
}

export function CustomerQuote({ q, token, brand, above, financing, payOnline }: { q: ClientQuote; token: string; brand: ProposalBrand; above?: React.ReactNode; financing?: React.ReactNode; payOnline?: boolean }) {
  return (
    <QuoteDocument
      q={q}
      base={`/q/${token}`}
      brand={brand}
      above={above}
      financing={financing}
      payOnline={payOnline}
      handlers={{
        accept: (v) => acceptQuoteAction(token, v),
        reject: (r) => rejectQuoteAction(token, r),
        changes: (t) => changesQuoteAction(token, t),
      }}
    />
  );
}
