// Admin Kathy (the books). Each company has its own key, made in Kathy under Company -> Connected CRM.
// The CRM sends each invoice whole, with its payments; Kathy makes its copy match (admin-kathy lib/crm.ts).

import { mockIntegrations } from "@/lib/env";

export type KathySale = {
  ref: string;
  number: string;
  status: "open" | "void";
  date: string;
  due: string | null;
  customer: { ref: string; name: string; email: string; phone: string; address: string };
  /** qty as a plain number, price in cents; a discount is a negative line. */
  lines: { what: string; qty: number; price: number; taxable: boolean }[];
  tax: number;
  taxPct: number | null;
  total: number;
  memo: string;
  payments: { ref: string; date: string; amount: number; how: string }[];
  hash: string;
};
export type KathyResult = { ref: string; ok: boolean; skipped?: boolean; error?: string };

export class KathyError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface KathyClient {
  /** The company the key writes to. */
  check(key: string): Promise<{ company: string }>;
  send(key: string, sales: KathySale[]): Promise<KathyResult[]>;
}

export const kathyUrl = () => (process.env.KATHY_URL || "https://kathy.officecrewsuite.com").replace(/\/+$/, "");

export function createKathyClient(base = kathyUrl()): KathyClient {
  async function call(key: string, init: RequestInit) {
    const res = await fetch(`${base}/api/crm/sync`, {
      ...init,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(55_000),
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) throw new KathyError(String(body?.error ?? `Kathy answered ${res.status}`), res.status);
    return body ?? {};
  }
  return {
    async check(key) {
      const b = await call(key, { method: "GET" });
      return { company: String(b.company ?? "") };
    },
    async send(key, sales) {
      const b = await call(key, { method: "POST", body: JSON.stringify({ sales }) });
      return (b.results as KathyResult[]) ?? [];
    },
  };
}

/** Accepts every sale; remembers what it got (tests read `sent`). */
export function createMockKathyClient() {
  const sent: KathySale[] = [];
  const client: KathyClient & { sent: KathySale[]; fail: Set<string> } = {
    sent,
    fail: new Set(),
    async check(key) {
      if (!key.startsWith("kathy_")) throw new KathyError("Key not recognized.", 401);
      return { company: "Test company" };
    },
    async send(_key, sales) {
      sent.push(...sales);
      return sales.map((s) => (client.fail.has(s.ref) ? { ref: s.ref, ok: false, error: "Refused in test" } : { ref: s.ref, ok: true }));
    },
  };
  return client;
}

let override: KathyClient | null = null;
/** Tests swap the client here. */
export function setKathyClient(c: KathyClient | null) {
  override = c;
}
export function getKathyClient(): KathyClient {
  return override ?? (mockIntegrations() ? createMockKathyClient() : createKathyClient());
}
