"use client";

import { ChangeOrderDocument } from "@/components/quotes/change-order-document";
import type { ClientChangeOrder } from "@/lib/quote-math";
import { acceptChangeOrderAction } from "./actions";

export function CustomerChangeOrder({ c, token }: { c: ClientChangeOrder; token: string }) {
  return <ChangeOrderDocument c={c} base={`/co/${token}`} accept={(v) => acceptChangeOrderAction(token, v)} />;
}
