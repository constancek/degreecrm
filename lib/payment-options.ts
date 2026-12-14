// Online payment settings and fees (DripJobs Settings -> Payments). Pure: used by Settings, the office pages, the
// customer pages and services/online-payments.ts. Money in cents, fees in basis points (310 = 3.10%).

import { z } from "zod";

const bool = (d: boolean) => z.boolean().catch(d).default(d);
const bps = (d: number) => z.number().int().min(0).max(1000).catch(d).default(d);

/** How a customer may pay one deposit or invoice. */
export const payOptionsSchema = z.object({
  card: bool(true),
  ach: bool(false),
  alt: bool(true),
  waiveCardFee: bool(false),
  waiveAchFee: bool(false),
  /** Proposals: show the financing widget (when financing is on in Settings). */
  financing: bool(true),
});
export type PayOptions = z.infer<typeof payOptionsSchema>;

export const paymentSettingsSchema = z.object({
  cardOn: bool(false),
  cardFeeBps: bps(0),
  achOn: bool(false),
  achFeeBps: bps(0),
  /** Cap on the ACH fee; null = no cap. */
  achFeeMaxCents: z.number().int().min(0).max(100_000).nullable().catch(null).default(null),
  altOn: bool(true),
  altLabel: z.string().max(40).catch("Pay with Other").default("Pay with Other"),
  /** Shown on proposals when the customer picks the alternative payment. */
  altQuoteText: z.string().max(4000).catch("").default(""),
  /** Shown on the customer's financing choice. */
  financingText: z.string().max(4000).catch("").default(""),
  /** Acorn Finance widget on proposals (DripJobs "Add Financing widget option to proposals"). */
  financingOn: bool(false),
  /** The company's own Acorn application link. */
  acornLink: z.string().max(500).catch("").default(""),
  /** For the "From $X/month" estimate; both set or no estimate. APR in basis points (999 = 9.99%). */
  financingAprBps: z.number().int().min(0).max(4000).nullable().catch(null).default(null),
  financingMonths: z.number().int().min(6).max(240).nullable().catch(null).default(null),
  deposit: payOptionsSchema.catch(payOptionsSchema.parse({})).default(payOptionsSchema.parse({})),
  invoice: payOptionsSchema.catch(payOptionsSchema.parse({ card: false })).default(payOptionsSchema.parse({ card: false })),
});
export type PaymentSettings = z.infer<typeof paymentSettingsSchema>;

/** Reads the stored JSON; anything missing or broken falls back to the default. */
export function paymentSettingsOf(json: unknown): PaymentSettings {
  return paymentSettingsSchema.parse(json && typeof json === "object" ? json : {});
}

export function payOptionsOf(json: unknown, fallback: PayOptions): PayOptions {
  return json && typeof json === "object" ? payOptionsSchema.parse({ ...fallback, ...(json as object) }) : fallback;
}

export type OnlineMethod = "card" | "ach";
export const ONLINE_METHOD_LABEL: Record<OnlineMethod, string> = { card: "Card", ach: "Bank account (ACH)" };

/** The convenience fee added on top of `amountCents` for this method, after the per-record waiver. */
export function feeFor(method: OnlineMethod, amountCents: number, s: PaymentSettings, o: PayOptions): number {
  if (method === "card") return o.waiveCardFee ? 0 : Math.round((amountCents * s.cardFeeBps) / 10_000);
  if (o.waiveAchFee) return 0;
  const fee = Math.round((amountCents * s.achFeeBps) / 10_000);
  return s.achFeeMaxCents === null ? fee : Math.min(fee, s.achFeeMaxCents);
}

/** The methods a customer actually gets: on in Settings, allowed on the record, and a payment provider connected. */
export function methodsFor(s: PaymentSettings, o: PayOptions, connected: boolean): OnlineMethod[] {
  if (!connected) return [];
  const out: OnlineMethod[] = [];
  if (s.cardOn && o.card) out.push("card");
  if (s.achOn && o.ach) out.push("ach");
  return out;
}

/** Monthly payment on `principalCents` over `months` at `aprBps` (standard amortization), rounded up to the cent. */
export function monthlyPayment(principalCents: number, aprBps: number, months: number): number {
  if (principalCents <= 0 || months <= 0) return 0;
  const r = aprBps / 10_000 / 12;
  if (r === 0) return Math.ceil(principalCents / months);
  return Math.ceil((principalCents * r) / (1 - Math.pow(1 + r, -months)));
}

/** The financing widget for an amount, or null when it shouldn't show. */
export function financingOffer(s: PaymentSettings, o: PayOptions, amountCents: number) {
  if (!s.financingOn || !o.financing || !/^https:\/\//.test(s.acornLink) || amountCents <= 0) return null;
  const estimate = s.financingAprBps !== null && s.financingMonths !== null ? { monthlyCents: monthlyPayment(amountCents, s.financingAprBps, s.financingMonths), aprBps: s.financingAprBps, months: s.financingMonths } : null;
  return { estimate, text: s.financingText };
}
