"use client";

import { QuoteDocument } from "@/components/quotes/quote-document";
import type { ClientQuote } from "@/lib/quote-math";
import { acceptQuoteAction, changesQuoteAction, rejectQuoteAction } from "./actions";

export function CustomerQuote({ q, token }: { q: ClientQuote; token: string }) {
  return (
    <QuoteDocument
      q={q}
      base={`/q/${token}`}
      handlers={{
        accept: (v) => acceptQuoteAction(token, v),
        reject: (r) => rejectQuoteAction(token, r),
        changes: (t) => changesQuoteAction(token, t),
      }}
    />
  );
}
