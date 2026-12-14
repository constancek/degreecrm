// Stripe Checkout for online card / bank (ACH) payments, over Stripe's REST API (no SDK).
// Test mode until the owner says go live: a live key (sk_live_…) is refused unless STRIPE_ALLOW_LIVE=1.
// MOCK_INTEGRATIONS=1 swaps in an in-process stand-in whose checkout page is /api/dev/stripe-checkout/<id>.

import { createHmac, timingSafeEqual } from "node:crypto";
import { appUrl, mockIntegrations } from "@/lib/env";

export type CheckoutInput = {
  method: "card" | "ach";
  amountCents: number;
  feeCents: number;
  description: string;
  customerEmail?: string | null;
  /** Must contain {CHECKOUT_SESSION_ID}. */
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
};

export type CheckoutSession = {
  id: string;
  url: string | null;
  /** open | complete | expired */
  status: string;
  /** paid | unpaid | no_payment_required */
  paymentStatus: string;
  amountTotal: number;
  metadata: Record<string, string>;
  /** pi_… once paid (for refunds). */
  paymentIntent: string | null;
};

export interface StripeClient {
  /** "test" | "live" | "mock" */
  mode: string;
  createCheckout(input: CheckoutInput): Promise<CheckoutSession>;
  getCheckout(id: string): Promise<CheckoutSession>;
  /** Refunds part or all of a paid PaymentIntent. */
  refund(paymentIntent: string, amountCents: number, metadata: Record<string, string>): Promise<{ id: string; status: string }>;
}

export class StripeError extends Error {}

type Raw = { id: string; url: string | null; status: string; payment_status: string; amount_total: number | null; metadata: Record<string, string> | null; payment_intent?: string | { id: string } | null };
const fromRaw = (r: Raw): CheckoutSession => ({ id: r.id, url: r.url, status: r.status, paymentStatus: r.payment_status, amountTotal: r.amount_total ?? 0, metadata: r.metadata ?? {}, paymentIntent: typeof r.payment_intent === "string" ? r.payment_intent : (r.payment_intent?.id ?? null) });

function form(input: CheckoutInput): URLSearchParams {
  const f = new URLSearchParams();
  f.set("mode", "payment");
  f.set("success_url", input.successUrl);
  f.set("cancel_url", input.cancelUrl);
  f.set("payment_method_types[0]", input.method === "card" ? "card" : "us_bank_account");
  if (input.customerEmail) f.set("customer_email", input.customerEmail);
  const lines: [string, number][] = [[input.description, input.amountCents]];
  if (input.feeCents > 0) lines.push(["Convenience fee", input.feeCents]);
  lines.forEach(([name, cents], i) => {
    f.set(`line_items[${i}][quantity]`, "1");
    f.set(`line_items[${i}][price_data][currency]`, "usd");
    f.set(`line_items[${i}][price_data][unit_amount]`, String(cents));
    f.set(`line_items[${i}][price_data][product_data][name]`, name.slice(0, 250));
  });
  for (const [k, v] of Object.entries(input.metadata)) {
    f.set(`metadata[${k}]`, v);
    f.set(`payment_intent_data[metadata][${k}]`, v);
  }
  return f;
}

export function createStripeRestClient(secretKey: string): StripeClient {
  const call = async (method: "GET" | "POST", path: string, body?: URLSearchParams) => {
    const res = await fetch(`https://api.stripe.com/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${secretKey}`, ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
      body,
    });
    const json = (await res.json().catch(() => ({}))) as Raw & { error?: { message?: string } };
    if (!res.ok) throw new StripeError(json.error?.message ?? `Stripe ${res.status}`);
    return json;
  };
  return {
    mode: secretKey.startsWith("sk_live_") ? "live" : "test",
    async createCheckout(input) {
      return fromRaw(await call("POST", "/checkout/sessions", form(input)));
    },
    async getCheckout(id) {
      if (!/^cs_[\w]+$/.test(id)) throw new StripeError("Unknown checkout");
      return fromRaw(await call("GET", `/checkout/sessions/${id}`));
    },
    async refund(paymentIntent, amountCents, metadata) {
      const f = new URLSearchParams({ payment_intent: paymentIntent, amount: String(amountCents) });
      for (const [k, v] of Object.entries(metadata)) f.set(`metadata[${k}]`, v);
      const r = (await call("POST", "/refunds", f)) as unknown as { id: string; status: string };
      return { id: r.id, status: r.status };
    },
  };
}

/** The stand-in: sessions live in this process; `complete` is what its checkout page (or a test) calls. */
export function createMockStripeClient(): StripeClient & { complete(id: string, outcome?: "paid" | "processing" | "failed"): CheckoutSession; sessions: Map<string, CheckoutSession & { input: CheckoutInput }>; refunds: { paymentIntent: string; amountCents: number }[] } {
  const sessions = ((globalThis as Record<string, unknown>).__mockStripe ??= new Map()) as Map<string, CheckoutSession & { input: CheckoutInput }>;
  const refunds = ((globalThis as Record<string, unknown>).__mockStripeRefunds ??= []) as { paymentIntent: string; amountCents: number }[];
  return {
    mode: "mock",
    sessions,
    refunds,
    async refund(paymentIntent, amountCents) {
      refunds.push({ paymentIntent, amountCents });
      return { id: `re_mock_${refunds.length}`, status: "succeeded" };
    },
    async createCheckout(input) {
      const id = `mock_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      const s = { id, url: `${appUrl()}/api/dev/stripe-checkout/${id}`, status: "open", paymentStatus: "unpaid", amountTotal: input.amountCents + input.feeCents, metadata: input.metadata, paymentIntent: null as string | null, input };
      sessions.set(id, s);
      return s;
    },
    async getCheckout(id) {
      const s = sessions.get(id);
      if (!s) throw new StripeError("Unknown checkout");
      return s;
    },
    complete(id, outcome = "paid") {
      const s = sessions.get(id);
      if (!s) throw new StripeError("Unknown checkout");
      s.status = outcome === "failed" ? "expired" : "complete";
      s.paymentStatus = outcome === "paid" ? "paid" : "unpaid";
      if (outcome === "paid") s.paymentIntent = `pi_mock_${id}`;
      if (outcome === "processing") s.metadata = { ...s.metadata, mockAsync: "1" };
      return s;
    },
  };
}

let override: StripeClient | null = null;
export function setStripeClient(c: StripeClient | null) {
  override = c;
}

/** The connected client, or null when no key is set (online payment buttons then don't show). */
export function getStripeClient(): StripeClient | null {
  if (override) return override;
  if (mockIntegrations()) return createMockStripeClient();
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (key.startsWith("sk_live_") && process.env.STRIPE_ALLOW_LIVE !== "1") {
    console.error("[stripe] a live key is set but STRIPE_ALLOW_LIVE is not 1: online payments stay off");
    return null;
  }
  return createStripeRestClient(key);
}

/**
 * Checks a webhook's Stripe-Signature header (v1 HMAC-SHA256 of "<t>.<body>") and its age (5 minutes).
 * Returns the parsed event, or null when it doesn't check out.
 */
export function verifyStripeWebhook(body: string, header: string | null, secret: string, now = Date.now()): { type: string; data: { object: Record<string, unknown> } } | null {
  if (!header || !secret) return null;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return null;
  const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest();
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => Buffer.from(p.slice(3), "hex"));
  if (!sigs.some((s) => s.length === expected.length && timingSafeEqual(s, expected))) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
