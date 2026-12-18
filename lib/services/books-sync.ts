// Admin Kathy keeps the books; the CRM keeps the papers. Once a night (3-4 am Eastern, booksHour) each company with a Kathy key sends Kathy every invoice
// that isn't a draft (past ones too), whole, with its payments, plus the older Degree payments that never had an invoice here
// (deposits, final payments and service fees from the QuickBooks days). Only what changed since Kathy last took it is sent:
// BooksSync keeps a fingerprint per paper. Kathy refuses what it can't book (a closed month, a payment already in a bank deposit);
// that is shown in Settings -> Connections and tried again the next night. The owner can also press "Send now".

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { dateToEasternLocal } from "@/lib/eastern";
import { PAY_METHOD_LABEL, invoiceSums } from "@/lib/invoice-labels";
import { getKathyClient, KathyError, kathyUrl, type KathySale } from "@/lib/integrations/kathy";
import { isOwner, ValidationError, ForbiddenError, type Actor } from "./actor";

const keyName = (companyId: string) => `kathy_key:${companyId}`;
type StoredKey = { key: string; company: string; savedAt: string };
const RETRY_AFTER_MS = 20 * 3_600_000; // refused ones go again the next night
const BATCH = 50;

async function storedKey(companyId: string): Promise<StoredKey | null> {
  const row = await db.setting.findUnique({ where: { key: keyName(companyId) } });
  return (row?.value as StoredKey | null) ?? null;
}

/** Owner pastes the key Kathy made. It is checked with Kathy, then kept encrypted. */
export async function saveKathyKey(actor: Actor, companyId: string, raw: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can connect the books");
  const key = raw.trim();
  if (!key.startsWith("kathy_")) throw new ValidationError("Paste the key Admin Kathy showed you. It starts with kathy_");
  let company: string;
  try {
    ({ company } = await getKathyClient().check(key));
  } catch (e) {
    throw new ValidationError(e instanceof KathyError && e.status === 401 ? "Kathy doesn't recognize that key." : "Couldn't reach Admin Kathy. Try again.");
  }
  const value: StoredKey = { key: encrypt(key), company, savedAt: new Date().toISOString() };
  await db.setting.upsert({ where: { key: keyName(companyId) }, create: { key: keyName(companyId), value }, update: { value } });
  return company;
}

/** Stops sending. What Kathy already has stays there. */
export async function removeKathyKey(actor: Actor, companyId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can disconnect the books");
  await db.setting.deleteMany({ where: { key: keyName(companyId) } });
}

export async function booksStatus(companyId: string) {
  const k = await storedKey(companyId);
  const [synced, problems] = await Promise.all([
    db.booksSync.count({ where: { companyId, syncedAt: { not: null }, error: null } }),
    db.booksSync.findMany({ where: { companyId, error: { not: null } }, orderBy: { updatedAt: "desc" }, take: 50 }),
  ]);
  const last = await db.booksSync.findFirst({ where: { companyId, syncedAt: { not: null } }, orderBy: { syncedAt: "desc" }, select: { syncedAt: true } });
  return { connected: Boolean(k), company: k?.company ?? null, url: kathyUrl(), synced, problems, lastSyncedAt: last?.syncedAt ?? null };
}

// ---------- building what Kathy gets ----------

const fingerprint = (s: Omit<KathySale, "hash">) => createHash("sha256").update(JSON.stringify(s)).digest("hex").slice(0, 32);
type Addr = { street: string; unit: string | null; city: string; state: string; zip: string | null } | null | undefined;
const addressOf = (p: Addr) => (p ? [p.street + (p.unit ? ` ${p.unit}` : ""), [p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].join(", ") : "");
type Who = { id: string; name: string; email: string | null; phone: string | null } | null | undefined;
const customerOf = (c: Who, fallbackRef: string, fallbackName: string, where: Addr) => ({
  ref: c ? `cust:${c.id}` : fallbackRef,
  name: (c?.name || fallbackName).trim().slice(0, 140) || "Customer",
  email: c?.email ?? "",
  phone: c?.phone ?? "",
  address: addressOf(where).slice(0, 500),
});
const done = (s: Omit<KathySale, "hash">): KathySale => ({ ...s, hash: fingerprint(s) });

async function invoiceSales(companyId: string): Promise<KathySale[]> {
  const rows = await db.invoice.findMany({
    where: { companyId, status: { not: "draft" } },
    include: {
      items: { orderBy: { sortOrder: "asc" } },
      payments: { orderBy: [{ paidOn: "asc" }, { createdAt: "asc" }] },
      adjustments: { orderBy: { createdAt: "asc" } },
      property: true,
      job: { include: { customer: true, property: true, lead: { include: { customer: true, property: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((inv) => {
    const sums = invoiceSums(inv, "0000-00-00");
    const who = inv.job.customer ?? inv.job.lead?.customer;
    const lines = [
      ...inv.items.map((i) => ({ what: i.description || "Item", qty: i.qty, price: i.unitCents, taxable: i.taxable && inv.taxCents > 0 })),
      ...inv.adjustments.map((a) => ({ what: a.name || (a.kind === "late_fee" ? "Late fee" : "Discount"), qty: 1, price: a.kind === "late_fee" ? a.amountCents : -a.amountCents, taxable: false })),
    ];
    return done({
      ref: `inv:${inv.id}`,
      number: inv.number,
      status: inv.status === "void" ? "void" : "open",
      date: inv.issuedOn,
      due: inv.dueOn || null,
      customer: customerOf(who, `job:${inv.jobId}`, inv.job.title, inv.property ?? inv.job.property ?? inv.job.lead?.property),
      lines: lines.length ? lines : [{ what: inv.title || inv.job.title, qty: 1, price: 0, taxable: false }],
      tax: inv.taxCents,
      taxPct: inv.taxBps != null ? inv.taxBps / 100 : null,
      total: sums.totalCents,
      memo: (inv.title || inv.job.title).slice(0, 2000),
      payments: inv.payments
        .filter((p) => p.amountCents - p.refundedCents > 0)
        .map((p) => ({
          ref: `ipay:${p.id}`,
          date: p.paidOn,
          amount: p.amountCents - p.refundedCents,
          how: [PAY_METHOD_LABEL[p.method], p.reference].filter(Boolean).join(" ").slice(0, 100),
        })),
    });
  });
}

const KIND_LABEL = { deposit: "Deposit", progress: "Progress payment", final: "Final payment", service_fee: "Service fee" } as const;
const METHOD_LABEL: Record<string, string> = { card: "Card", ach: "Bank transfer", check: "Check", cash: "Cash", financing: "Financing", quickbooks_invoice: "Paid on a QuickBooks invoice", other: "Other" };

/** Degree money from before invoices lived here: each payment is its own paid-in-full sale. */
async function olderPayments(companyId: string): Promise<KathySale[]> {
  const rows = await db.payment.findMany({
    where: { OR: [{ job: { companyId } }, ...(companyId === "degree" ? [{ jobId: null }] : [])] },
    include: {
      job: { include: { lead: { include: { customer: true, property: true } } } },
      proposal: { include: { lead: { include: { customer: true, property: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((p) => {
    const lead = p.job?.lead ?? p.proposal?.lead;
    const date = dateToEasternLocal(p.createdAt).slice(0, 10);
    const what = `${KIND_LABEL[p.kind]}${p.job ? `: ${p.job.title}` : ""}`;
    return done({
      ref: `pay:${p.id}`,
      number: `${p.job?.number ?? "DOC"}-${p.kind.replace("_", "-")}`.slice(0, 30),
      status: p.status === "succeeded" ? "open" : "void",
      date,
      due: date,
      customer: customerOf(lead?.customer, `lead:${lead?.id ?? p.id}`, p.job?.title ?? "Customer", lead?.property),
      lines: [{ what, qty: 1, price: p.amountCents, taxable: false }],
      tax: 0,
      taxPct: null,
      total: p.amountCents,
      memo: what.slice(0, 2000),
      payments: p.status === "succeeded" && p.amountCents > 0 ? [{ ref: `ppay:${p.id}`, date, amount: p.amountCents, how: (METHOD_LABEL[p.method] ?? "") + (p.cardLast4 ? ` ${p.cardLast4}` : "") }] : [],
    });
  });
}

export async function salesFor(companyId: string) {
  return [...(await olderPayments(companyId)), ...(await invoiceSales(companyId))];
}

// ---------- sending ----------

/** The nightly send: the tick tries at :04, :14 … :54 between 3 and 4 am Eastern. After the first try only what's left goes. */
export function booksHour(now: Date) {
  const local = dateToEasternLocal(now);
  return local.slice(11, 13) === "03" && now.getUTCMinutes() % 10 === 4;
}

/** Owner's "Send now" for one company. Returns how many Kathy took and how many still wait (a big first send goes in parts). */
export async function sendBooksNow(actor: Actor, companyId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can send to the books");
  if (!(await storedKey(companyId))) throw new ValidationError("Connect this company to Admin Kathy first.");
  const took = await syncBooks(new Date(), 500, companyId);
  return { took, left: await waitingFor(companyId) };
}

async function waitingFor(companyId: string) {
  const [sales, seen] = await Promise.all([salesFor(companyId), db.booksSync.findMany({ where: { companyId } })]);
  const last = new Map(seen.map((s) => [s.ref, s.hash]));
  return sales.filter((s) => last.get(s.ref) !== s.hash).length;
}

/** One pass for every connected company (or one). Returns how many papers Kathy took. */
export async function syncBooks(now = new Date(), limit = 500, onlyCompanyId?: string) {
  const keys = await db.setting.findMany({ where: { key: onlyCompanyId ? `kathy_key:${onlyCompanyId}` : { startsWith: "kathy_key:" } } });
  const client = getKathyClient();
  let took = 0;
  for (const row of keys) {
    const companyId = row.key.slice("kathy_key:".length);
    const key = decrypt((row.value as StoredKey).key);
    const [sales, seen] = await Promise.all([salesFor(companyId), db.booksSync.findMany({ where: { companyId } })]);
    const last = new Map(seen.map((s) => [s.ref, s]));
    const due = sales.filter((s) => {
      const was = last.get(s.ref);
      if (!was || was.hash !== s.hash) return true;
      return Boolean(was.error) && now.getTime() - was.updatedAt.getTime() > RETRY_AFTER_MS;
    }).slice(0, limit);
    for (let i = 0; i < due.length; i += BATCH) {
      const batch = due.slice(i, i + BATCH);
      const results = new Map((await client.send(key, batch)).map((r) => [r.ref, r]));
      for (const s of batch) {
        const r = results.get(s.ref);
        const error = r?.ok ? null : (r?.error ?? "Kathy didn't answer for this one.").slice(0, 500);
        // A refused paper goes again when it changes, or after RETRY_AFTER_MS.
        const data = { companyId, hash: s.hash, error, ...(r?.ok && { syncedAt: now }) };
        await db.booksSync.upsert({ where: { ref: s.ref }, create: { ref: s.ref, ...data }, update: data });
        if (r?.ok) took++;
      }
    }
  }
  return took;
}
