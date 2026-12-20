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
  /** The KathyJob ref it bills, so the income lands on Kathy's job too. */
  job: string | null;
  hash: string;
};
/** A CRM job. Kathy makes its own job for it and keeps its costs there. */
export type KathyJob = {
  ref: string;
  number: string;
  name: string;
  customer: KathySale["customer"] | null;
  status: "planned" | "active" | "done" | "cancelled";
  /** cents, with accepted change orders */
  contract: number;
  start: string | null;
  end: string | null;
  hash: string;
};
/** One cost Kathy has on a job; amount in cents. */
export type KathyCost = { key: string; date: string; what: string; account: string; type: string | null; code: string; amount: number };
export type KathyResult = { ref: string; ok: boolean; skipped?: boolean; error?: string };

export class KathyError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface KathyClient {
  /** The company the key writes to. */
  check(key: string): Promise<{ company: string }>;
  /** Jobs go before the invoices that point at them. */
  send(key: string, papers: { jobs?: KathyJob[]; sales?: KathySale[] }): Promise<KathyResult[]>;
  /** What Kathy has spent on these jobs. Jobs Kathy doesn't have yet are left out. */
  costs(key: string, jobRefs: string[]): Promise<Record<string, { job: number; lines: KathyCost[] }>>;
}

export const kathyUrl = () => (process.env.KATHY_URL || "https://kathy.officecrewsuite.com").replace(/\/+$/, "");

export function createKathyClient(base = kathyUrl()): KathyClient {
  async function call(key: string, init: RequestInit, path = "/api/crm/sync") {
    const res = await fetch(`${base}${path}`, {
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
    async send(key, papers) {
      const b = await call(key, { method: "POST", body: JSON.stringify({ jobs: papers.jobs ?? [], sales: papers.sales ?? [] }) });
      return (b.results as KathyResult[]) ?? [];
    },
    async costs(key, jobRefs) {
      const b = await call(key, { method: "POST", body: JSON.stringify({ jobs: jobRefs }) }, "/api/crm/costs");
      return (b.jobs as Record<string, { job: number; lines: KathyCost[] }>) ?? {};
    },
  };
}

/** Accepts every paper; remembers what it got (tests read `sent` / `jobs`, and put costs in `costLines`). */
export function createMockKathyClient() {
  const sent: KathySale[] = [];
  const jobs: KathyJob[] = [];
  const client: KathyClient & { sent: KathySale[]; jobs: KathyJob[]; fail: Set<string>; costLines: Map<string, KathyCost[]> } = {
    sent,
    jobs,
    fail: new Set(),
    costLines: new Map(),
    async check(key) {
      if (!key.startsWith("kathy_")) throw new KathyError("Key not recognized.", 401);
      return { company: "Test company" };
    },
    async send(_key, papers) {
      const all = [...(papers.jobs ?? []), ...(papers.sales ?? [])];
      jobs.push(...(papers.jobs ?? []));
      sent.push(...(papers.sales ?? []));
      return all.map((s) => (client.fail.has(s.ref) ? { ref: s.ref, ok: false, error: "Refused in test" } : { ref: s.ref, ok: true }));
    },
    async costs(_key, refs) {
      const known = new Set(jobs.map((j) => j.ref));
      return Object.fromEntries(refs.filter((r) => known.has(r)).map((r, i) => [r, { job: 100 + i, lines: client.costLines.get(r) ?? [] }]));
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
