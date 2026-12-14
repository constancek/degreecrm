"use client";

import { QuoteDocument } from "@/components/quotes/quote-document";
import type { ProposalBrand } from "@/lib/company-look";
import type { ClientQuote } from "@/lib/quote-math";
import { acceptQuoteAction, changesQuoteAction, rejectQuoteAction } from "./actions";

export function CustomerQuote({ q, token, brand }: { q: ClientQuote; token: string; brand: ProposalBrand }) {
  return (
    <QuoteDocument
      q={q}
      base={`/q/${token}`}
      brand={brand}
      handlers={{
        accept: (v) => acceptQuoteAction(token, v),
        reject: (r) => rejectQuoteAction(token, r),
        changes: (t) => changesQuoteAction(token, t),
      }}
    />
  );
}
