// Admin Kathy keeps the books; the CRM keeps the papers. Jobs go too (before their invoices): Kathy makes a job for each, and what a job
// costs is entered only in Kathy (bills, card and bank transactions, payroll hours). After each send the CRM reads those costs back
// into BooksCost (pullCosts), and the job's cost card counts them in place of its own purchase orders, work logs and other costs
// (`Company.costsFromBooks`, on while a key is saved). "Get costs from Kathy now" on a job does the same for that one job. Once a night (3-4 am Eastern, booksHour) each company with a Kathy key sends Kathy every invoice
// that isn't a draft (past ones too), whole, with its payments, plus the older Degree payments that never had an invoice here
// (deposits, final payments and service fees from the QuickBooks days). Only what changed since Kathy last took it is sent:
// BooksSync keeps a fingerprint per paper. Kathy refuses what it can't book (a closed month, a payment already in a bank deposit);
// that is shown in Settings -> Connections and tried again the next night. The owner can also press "Send now".

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { dateToEasternLocal } from "@/lib/eastern";
import { PAY_METHOD_LABEL, invoiceSums } from "@/lib/invoice-labels";
import { getKathyClient, KathyError, kathyUrl, type KathyClient, type KathyJob, type KathySale } from "@/lib/integrations/kathy";
import { canWorkIn, isOwner, NotFoundError, ValidationError, ForbiddenError, type Actor } from "./actor";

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
  await db.$transaction([
    db.setting.upsert({ where: { key: keyName(companyId) }, create: { key: keyName(companyId), value }, update: { value } }),
    db.company.update({ where: { id: companyId }, data: { costsFromBooks: true } }),
  ]);
  return company;
}

/** Stops sending. What Kathy already has stays there. */
export async function removeKathyKey(actor: Actor, companyId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can disconnect the books");
  await db.$transaction([
    db.setting.deleteMany({ where: { key: keyName(companyId) } }),
    db.company.update({ where: { id: companyId }, data: { costsFromBooks: false } }),
  ]);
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

const fingerprint = (s: object) => createHash("sha256").update(JSON.stringify(s)).digest("hex").slice(0, 32);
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
      job: `job:${inv.jobId}`,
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
      job: p.jobId ? `job:${p.jobId}` : null,
      payments: p.status === "succeeded" && p.amountCents > 0 ? [{ ref: `ppay:${p.id}`, date, amount: p.amountCents, how: (METHOD_LABEL[p.method] ?? "") + (p.cardLast4 ? ` ${p.cardLast4}` : "") }] : [],
    });
  });
}

export async function salesFor(companyId: string) {
  return [...(await olderPayments(companyId)), ...(await invoiceSales(companyId))];
}

const KATHY_STATUS = { estimating: "planned", unscheduled: "planned", scheduled: "planned", on_hold: "planned", in_progress: "active", completed: "done", invoiced: "done", paid: "done", cancelled: "cancelled" } as const;
const ymdOrNull = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

/** Every job of the company, as Kathy gets it. */
export async function jobsFor(companyId: string, onlyJobId?: string): Promise<KathyJob[]> {
  const rows = await db.job.findMany({
    where: { companyId, ...(onlyJobId && { id: onlyJobId }) },
    include: { customer: true, property: true, lead: { include: { customer: true, property: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((j) => {
    const who = j.customer ?? j.lead?.customer;
    const start = ymdOrNull(j.startDate), end = ymdOrNull(j.endDate);
    const job: Omit<KathyJob, "hash"> = {
      ref: `job:${j.id}`,
      number: (j.number || `JOB-${j.id.slice(-6)}`).slice(0, 30),
      name: (j.title || "Job").trim().slice(0, 150) || "Job",
      customer: who ? customerOf(who, `job:${j.id}`, j.title, j.property ?? j.lead?.property) : null,
      status: KATHY_STATUS[j.status],
      contract: Math.max(0, j.totalCents),
      start,
      end: start && end && end < start ? null : end,
    };
    return { ...job, hash: fingerprint(job) };
  });
}

/** Jobs first, so the invoices that point at them land on them. */
async function papersFor(companyId: string) {
  return [...(await jobsFor(companyId)), ...(await salesFor(companyId))];
}
const isJob = (p: KathyJob | KathySale): p is KathyJob => p.ref.startsWith("job:");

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
  const [sales, seen] = await Promise.all([papersFor(companyId), db.booksSync.findMany({ where: { companyId } })]);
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
    const [sales, seen] = await Promise.all([papersFor(companyId), db.booksSync.findMany({ where: { companyId } })]);
    const last = new Map(seen.map((s) => [s.ref, s]));
    const due = sales.filter((s) => {
      const was = last.get(s.ref);
      if (!was || was.hash !== s.hash) return true;
      return Boolean(was.error) && now.getTime() - was.updatedAt.getTime() > RETRY_AFTER_MS;
    }).slice(0, limit);
    for (let i = 0; i < due.length; i += BATCH) {
      const batch = due.slice(i, i + BATCH);
      const results = new Map((await client.send(key, { jobs: batch.filter(isJob), sales: batch.filter((p): p is KathySale => !isJob(p)) })).map((r) => [r.ref, r]));
      for (const s of batch) {
        const r = results.get(s.ref);
        const error = r?.ok ? null : (r?.error ?? "Kathy didn't answer for this one.").slice(0, 500);
        // A refused paper goes again when it changes, or after RETRY_AFTER_MS.
        const data = { companyId, hash: s.hash, error, ...(r?.ok && { syncedAt: now }) };
        await db.booksSync.upsert({ where: { ref: s.ref }, create: { ref: s.ref, ...data }, update: data });
        if (r?.ok) took++;
      }
    }
    try {
      await pullCosts(client, key, companyId, now);
    } catch (e) {
      console.error("books: reading job costs failed", companyId, e);
    }
  }
  return took;
}

// ---------- reading costs back ----------

const PULL_EVERY_MS = 12 * 3_600_000; // the nightly send tries six times; costs are read once
const COST_TYPES = new Set(["materials", "labor", "subs", "equipment", "other"]);

/** Reads what Kathy has spent on the company's jobs (or one job) and makes BooksCost match. Returns how many jobs were read. */
async function pullCosts(client: KathyClient, key: string, companyId: string, now: Date, onlyJobId?: string) {
  const sent = await db.booksSync.findMany({ where: { companyId, ref: onlyJobId ? `job:${onlyJobId}` : { startsWith: "job:" }, syncedAt: { not: null } }, select: { ref: true } });
  const jobIds = sent.map((s) => s.ref.slice(4));
  const jobs = await db.job.findMany({
    where: { id: { in: jobIds }, companyId, ...(!onlyJobId && { OR: [{ booksCostsAt: null }, { booksCostsAt: { lt: new Date(now.getTime() - PULL_EVERY_MS) } }] }) },
    select: { id: true },
  });
  let read = 0;
  for (let i = 0; i < jobs.length; i += 200) {
    const refs = jobs.slice(i, i + 200).map((j) => `job:${j.id}`);
    const got = await client.costs(key, refs);
    for (const [ref, { job: booksJobId, lines }] of Object.entries(got)) {
      const jobId = ref.slice(4);
      if (!refs.includes(ref)) continue;
      const seen = new Set<string>();
      const rows = lines
        .filter((l) => typeof l.key === "string" && l.key && !seen.has(l.key) && seen.add(l.key) && Number.isSafeInteger(l.amount) && l.amount !== 0)
        .map((l) => ({
          companyId,
          jobId,
          key: l.key.slice(0, 60),
          date: ymdOrNull(l.date) ?? "",
          what: String(l.what ?? "").slice(0, 300),
          account: String(l.account ?? "").slice(0, 120),
          type: l.type && COST_TYPES.has(l.type) ? l.type : null,
          code: String(l.code ?? "").slice(0, 60),
          amountCents: l.amount,
        }))
        .filter((l) => l.date);
      await db.$transaction([
        db.booksCost.deleteMany({ where: { jobId } }),
        db.booksCost.createMany({ data: rows }),
        db.job.update({ where: { id: jobId }, data: { booksJobId: Number.isSafeInteger(booksJobId) ? booksJobId : null, booksCostsAt: now } }),
      ]);
      read++;
    }
  }
  return read;
}

/** "Get costs from Kathy now" on a job: sends the job if it changed, then reads its costs. */
export async function refreshJobCosts(actor: Actor, jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId }, select: { id: true, companyId: true } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  const row = await db.setting.findUnique({ where: { key: keyName(job.companyId) } });
  if (!row) throw new ValidationError("This company isn't connected to Admin Kathy. The owner connects it in Settings -> Connections.");
  const key = decrypt((row.value as StoredKey).key);
  const client = getKathyClient();
  const [paper] = await jobsFor(job.companyId, jobId);
  const was = await db.booksSync.findUnique({ where: { ref: paper!.ref } });
  const now = new Date();
  try {
    if (was?.hash !== paper!.hash || was.error) {
      const [r] = await client.send(key, { jobs: [paper!] });
      const error = r?.ok ? null : (r?.error ?? "Kathy didn't answer for this one.").slice(0, 500);
      const data = { companyId: job.companyId, hash: paper!.hash, error, ...(r?.ok && { syncedAt: now }) };
      await db.booksSync.upsert({ where: { ref: paper!.ref }, create: { ref: paper!.ref, ...data }, update: data });
      if (error) throw new ValidationError(`Kathy refused this job: ${error}`);
    }
    await pullCosts(client, key, job.companyId, now, jobId);
  } catch (e) {
    if (e instanceof ValidationError) throw e;
    throw new ValidationError("Couldn't reach Admin Kathy. Try again.");
  }
  return db.booksCost.count({ where: { jobId } });
}
