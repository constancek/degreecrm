// Copy Bulldog's records out of DripJobs: customers, their notes and texts, sales deals, jobs, proposals (with their lines
// and packages), invoices and payments.
// The file is built from DripJobs' own exports and pages (read only). Reading is separate from saving, so the owner
// sees what will happen first. Every record keeps its DripJobs id (importRef), so running it twice adds nothing twice.
// Nothing is texted or emailed, and nothing is sent to QuickBooks.

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { randomToken } from "@/lib/crypto";
import { db, type Tx } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { ForbiddenError, ValidationError, actorUserId, isOwner, type Actor } from "./actor";
import { nextNumber } from "./companies";
import { DEAL_STAGE_LABEL, OPEN_DEAL_STAGES } from "@/lib/deal-stages";
import { changeOrderTotals } from "@/lib/quote-math";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().int().min(-100_000_000).max(100_000_000);
const text = (max: number) => z.string().trim().max(max);

const QUOTE_FLAGS = ["showSchedule", "showSchedulePct", "quantityOnly", "hideTotal", "hideTopDeposit", "hideBottomDeposit", "allowReject", "allowChanges"] as const;

const fileSchema = z.object({
  format: z.literal("dripjobs-export-1"),
  customers: z
    .array(
      z.object({
        ref: text(200).min(1),
        name: text(200).min(1),
        email: text(200).nullable(),
        phone: text(60).nullable(),
        street: text(200).nullable(),
        unit: text(50).nullable(),
        city: text(100).nullable(),
        state: text(40).nullable(),
        zip: text(10).nullable(),
        source: text(200).nullable(),
        since: ymd.nullable(),
        notes: z.array(z.object({ text: text(20_000), at: z.string().nullable(), category: text(100).nullable() })).max(2_000),
      }),
    )
    .max(20_000),
  jobs: z
    .array(
      z.object({
        ref: text(200).min(1),
        customerRef: text(200).min(1),
        title: text(200).min(1),
        status: z.enum(["estimating", "scheduled", "in_progress", "on_hold", "completed", "cancelled"]),
        stage: text(100).nullable(),
        contractCents: money,
        startDate: ymd.nullable(),
        endDate: ymd.nullable(),
        signedOn: ymd.nullable(),
        flag: text(500).optional(),
        proposal: z
          .object({ number: text(40), date: ymd.nullable(), items: z.array(z.object({ description: text(1000), qty: z.number().min(0).max(1_000_000), unitCents: money, taxCents: money })).max(200) })
          .optional(),
        invoices: z
          .array(
            z.object({
              ref: text(200).min(1),
              number: text(40),
              issuedOn: ymd,
              dueOn: ymd,
              taxCents: money,
              totalCents: money,
              items: z.array(z.object({ description: text(1000), qty: z.number().min(0).max(1_000_000), unitCents: money })).max(200),
              payments: z
                .array(
                  z.object({
                    ref: text(200).min(1),
                    amountCents: money,
                    paidOn: ymd,
                    method: z.enum(["check", "zelle", "cash", "card", "bank", "cashapp", "financing", "other"]),
                    reference: text(200),
                  }),
                )
                .max(200),
            }),
          )
          .max(50),
      }),
    )
    .max(5_000),
  // Sales pipeline deals (optional: older files have none).
  deals: z
    .array(
      z.object({
        ref: text(200).min(1),
        customerRef: text(200).min(1),
        title: text(200).min(1),
        stage: z.enum(OPEN_DEAL_STAGES),
        source: text(200),
        valueCents: z.number().int().min(0).max(100_000_000),
        createdOn: ymd.nullable(),
        updatedOn: ymd.nullable(),
        appointment: z.object({ at: z.string().datetime({ offset: true }), type: text(100), with: text(200) }).nullable(),
        /** The DripJobs proposal already in this file (or copied before) that is this deal's estimate. */
        jobRef: text(200).nullable(),
        flag: text(500).optional(),
      }),
    )
    .max(5_000)
    .default([]),
  // DripJobs proposals with their lines and packages (optional: older files have none). Each belongs to a job in the file.
  quotes: z
    .array(
      z.object({
        ref: text(200).min(1),
        jobRef: text(200).min(1),
        /** A deal copied earlier that has no estimate yet: this proposal's job becomes it. */
        dealRef: text(200).nullable(),
        number: text(40).nullable(),
        status: z.enum(["sent", "accepted", "rejected"]),
        date: ymd.nullable(),
        title: text(200).min(1),
        taxRateBps: z.number().int().min(0).max(5_000),
        depositBps: z.number().int().min(0).max(10_000),
        flags: z.object(Object.fromEntries(QUOTE_FLAGS.map((k) => [k, z.boolean().optional()])) as Record<(typeof QUOTE_FLAGS)[number], z.ZodOptional<z.ZodBoolean>>),
        terms: text(100_000),
        packages: z.array(z.object({ key: text(200).min(1), name: text(200).min(1), description: text(5_000), priceCents: money.nullable(), taxManual: z.boolean(), hideNotIncluded: z.boolean() })).max(6),
        items: z
          .array(
            z.object({
              name: text(200).min(1),
              description: text(20_000),
              qty: z.number().min(0).max(1_000_000),
              unit: text(20),
              unitCents: money,
              taxable: z.boolean(),
              optional: z.boolean(),
              textOnly: z.boolean(),
              packageKey: text(200).nullable(),
            }),
          )
          .max(300),
        accepted: z.object({ packageKey: text(200).nullable(), totalCents: money, on: ymd.nullable() }).nullable(),
        /** Its DripJobs change orders. Accepted ones are already in the job's DripJobs total, so the total isn't raised again. */
        changeOrders: z
          .array(
            z.object({
              ref: text(200).min(1),
              number: text(40).nullable(),
              status: z.enum(["draft", "sent", "accepted", "cancelled"]),
              createdOn: ymd.nullable(),
              acceptedOn: ymd.nullable(),
              taxRateBps: z.number().int().min(0).max(5_000),
              items: z.array(z.object({ name: text(200).min(1), description: text(20_000), qty: z.number().min(0).max(1_000_000), unit: text(20), unitCents: money, taxable: z.boolean() })).max(200),
            }),
          )
          .max(50)
          .default([]),
      }),
    )
    .max(5_000)
    .default([]),
  /** The terms on DripJobs' newest proposal: they become Settings -> Proposals terms if those are empty. */
  quoteTerms: text(100_000).optional(),
  quoteFlags: z.array(text(500)).max(500).default([]),
});
type ImportFile = z.infer<typeof fileSchema>;

/** Scope text for a copied invoice line: the same-named line of the job's DripJobs proposal (the approved package's
 *  first), its package, or its change order ("<name> Change order ..."). Empty when nothing matches. */
export function invoiceLineDetails(quote: ImportFile["quotes"][number] | undefined, line: string): string {
  if (!quote) return "";
  const key = (s: string) => s.trim().toLowerCase();
  const want = key(line);
  const accepted = quote.accepted?.packageKey ?? null;
  const items = [...quote.items].sort((a, b) => Number(b.packageKey === accepted || b.packageKey === null) - Number(a.packageKey === accepted || a.packageKey === null));
  const hit = items.find((i) => key(i.name) === want && i.description.trim());
  if (hit) return hit.description.trim();
  const pkg = quote.packages.find((x) => key(x.name) === want && x.description.trim());
  if (pkg) return pkg.description.trim();
  const coName = want.replace(/\s+change order\b.*$/, "");
  for (const co of quote.changeOrders) {
    const i = co.items.find((x) => key(x.name) === coName && x.description.trim());
    if (i) return i.description.trim();
  }
  return "";
}

export type DripJobsSummary = {
  customers: { add: number; matched: number; already: number };
  notes: number;
  jobs: { add: number; already: number; byStatus: Record<string, number> };
  deals: { add: number; already: number; byStage: Record<string, number>; valueCents: number };
  quotes: { add: number; already: number; byStatus: Record<string, number>; lines: number };
  changeOrders: { add: number; already: number };
  invoices: number;
  payments: { count: number; cents: number };
  owedCents: number;
  flags: string[];
};

function parse(raw: string): ImportFile {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ValidationError("That isn't a DripJobs copy file. Pick the dripjobs-import.json file.");
  }
  const r = fileSchema.safeParse(json);
  if (!r.success) throw new ValidationError(`That file doesn't look right: ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}`);
  const refs = new Set(r.data.customers.map((c) => c.ref));
  const missing = r.data.jobs.find((j) => !refs.has(j.customerRef));
  if (missing) throw new ValidationError(`Job "${missing.title}" points to a customer who isn't in the file`);
  const lost = r.data.deals.find((d) => !refs.has(d.customerRef));
  if (lost) throw new ValidationError(`Deal "${lost.title}" points to a customer who isn't in the file`);
  for (const q of r.data.quotes) {
    // A proposal whose job isn't in this file must have been copied before; that's checked when saving.
    const keys = new Set(q.packages.map((p) => p.key));
    if (q.items.some((i) => i.packageKey && !keys.has(i.packageKey)) || (q.accepted?.packageKey && !keys.has(q.accepted.packageKey)))
      throw new ValidationError(`DripJobs proposal ${q.number ?? q.title}: a line points to a package that isn't there`);
    if (q.status === "accepted" && !q.accepted) throw new ValidationError(`DripJobs proposal ${q.number ?? q.title} is approved but has no approval details`);
  }
  for (const j of r.data.jobs)
    for (const i of j.invoices) {
      const sub = i.items.reduce((s, it) => s + Math.round(it.qty * it.unitCents), 0);
      if (sub + i.taxCents !== i.totalCents) throw new ValidationError(`DripJobs invoice #${i.number}: the lines don't add up to its total`);
    }
  return r.data;
}

const noteRef = (customerRef: string, n: { text: string; at: string | null }) => "dj-note:" + createHash("sha256").update(`${customerRef}|${n.at}|${n.text}`).digest("hex").slice(0, 32);
const day = (d: string) => new Date(`${d}T17:00:00Z`); // noon Eastern: the date never shifts

/** Which customer in the CRM each DripJobs contact becomes: the one already copied, else same phone or email, else new. */
async function matchCustomers(tx: Tx, file: ImportFile) {
  const phones = file.customers.map((c) => normalizePhone(c.phone)).filter((v): v is string => Boolean(v));
  const emails = file.customers.map((c) => normalizeEmail(c.email)).filter((v): v is string => Boolean(v));
  const onFile = await tx.customer.findMany({
    where: { OR: [{ importRef: { in: file.customers.map((c) => c.ref) } }, { phone: { in: phones } }, { email: { in: emails, mode: "insensitive" } }] },
    select: { id: true, importRef: true, phone: true, email: true },
  });
  const byRef = new Map(onFile.filter((c) => c.importRef).map((c) => [c.importRef!, c.id]));
  const byPhone = new Map(onFile.filter((c) => c.phone).map((c) => [c.phone!, c.id]));
  const byEmail = new Map(onFile.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c.id]));
  const result = new Map<string, { id: string; kind: "already" | "matched" | "new" }>();
  const newByKey = new Map<string, string>(); // the same person twice in DripJobs becomes one customer
  for (const c of file.customers) {
    const phone = normalizePhone(c.phone);
    const email = normalizeEmail(c.email);
    const already = byRef.get(c.ref);
    if (already) {
      result.set(c.ref, { id: already, kind: "already" });
      continue;
    }
    const existing = (phone && byPhone.get(phone)) || (email && byEmail.get(email.toLowerCase()));
    if (existing) {
      result.set(c.ref, { id: existing, kind: "matched" });
      continue;
    }
    const keys = [phone, email?.toLowerCase(), !phone && !email ? `name:${c.name.toLowerCase()}|${(c.street ?? "").toLowerCase()}` : null].filter((k): k is string => Boolean(k));
    const twin = keys.map((k) => newByKey.get(k)).find(Boolean);
    const id = twin ?? randomUUID();
    for (const k of keys) newByKey.set(k, id);
    result.set(c.ref, { id, kind: twin ? "matched" : "new" });
  }
  return result;
}

async function plan(tx: Tx, file: ImportFile) {
  const customers = await matchCustomers(tx, file);
  const allCos = file.quotes.flatMap((q) => q.changeOrders);
  const [jobsOnFile, notesOnFile, dealsOnFile, quotesOnFile, cosOnFile] = await Promise.all([
    tx.job.findMany({ where: { importRef: { in: file.jobs.map((j) => j.ref) } }, select: { importRef: true } }),
    tx.activity.findMany({ where: { importRef: { in: file.customers.flatMap((c) => c.notes.map((n) => noteRef(c.ref, n))) } }, select: { importRef: true } }),
    tx.deal.findMany({ where: { importRef: { in: file.deals.map((d) => d.ref) } }, select: { importRef: true } }),
    tx.quote.findMany({ where: { importRef: { in: file.quotes.map((q) => q.ref) } }, select: { importRef: true } }),
    tx.changeOrder.findMany({ where: { importRef: { in: allCos.map((c) => c.ref) } }, select: { importRef: true } }),
  ]);
  const coDone = new Set(cosOnFile.map((c) => c.importRef));
  const changeOrders = file.quotes.flatMap((q) => q.changeOrders.filter((c) => !coDone.has(c.ref)).map((c) => ({ quoteRef: q.ref, c })));
  const quoteDone = new Set(quotesOnFile.map((q) => q.importRef));
  const quotes = file.quotes.filter((q) => !quoteDone.has(q.ref));
  const dealDone = new Set(dealsOnFile.map((d) => d.importRef));
  const deals = file.deals.filter((d) => !dealDone.has(d.ref));
  const jobDone = new Set(jobsOnFile.map((j) => j.importRef));
  const noteDone = new Set(notesOnFile.map((n) => n.importRef));
  const jobs = file.jobs.filter((j) => !jobDone.has(j.ref));
  const notes = file.customers.flatMap((c) => c.notes.filter((n) => n.text && !noteDone.has(noteRef(c.ref, n))).map((n) => ({ c, n })));
  const invoices = jobs.flatMap((j) => j.invoices);
  const payments = invoices.flatMap((i) => i.payments);
  const kinds = [...customers.values()];
  const summary: DripJobsSummary = {
    customers: { add: new Set(kinds.filter((k) => k.kind === "new").map((k) => k.id)).size, matched: kinds.filter((k) => k.kind === "matched").length, already: kinds.filter((k) => k.kind === "already").length },
    notes: notes.length,
    jobs: { add: jobs.length, already: jobDone.size, byStatus: jobs.reduce<Record<string, number>>((m, j) => ({ ...m, [j.status]: (m[j.status] ?? 0) + 1 }), {}) },
    invoices: invoices.length,
    payments: { count: payments.length, cents: payments.reduce((s, p) => s + p.amountCents, 0) },
    owedCents: invoices.reduce((s, i) => s + i.totalCents - i.payments.reduce((t, p) => t + p.amountCents, 0), 0),
    deals: { add: deals.length, already: dealDone.size, byStage: deals.reduce<Record<string, number>>((m, d) => ({ ...m, [d.stage]: (m[d.stage] ?? 0) + 1 }), {}), valueCents: deals.reduce((s, d) => s + d.valueCents, 0) },
    quotes: { add: quotes.length, already: quoteDone.size, byStatus: quotes.reduce<Record<string, number>>((m, q) => ({ ...m, [q.status]: (m[q.status] ?? 0) + 1 }), {}), lines: quotes.reduce((n, q) => n + q.items.length, 0) },
    changeOrders: { add: changeOrders.length, already: coDone.size },
    flags: [...(quotes.length ? file.quoteFlags : []), ...jobs.filter((j) => j.flag).map((j) => `${j.title}: ${j.flag}`), ...deals.filter((d) => d.flag).map((d) => `Deal "${d.title}": ${d.flag}`)],
  };
  return { customers, jobs, notes, deals, quotes, changeOrders, summary };
}

function ownerOnly(actor: Actor) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can copy records in from DripJobs");
}

async function bulldog(tx: Tx) {
  const company = await tx.company.findFirst({ where: { kind: "remodel" }, orderBy: { createdAt: "asc" } });
  if (!company) throw new ValidationError("There's no remodeling company set up to copy these into");
  return company;
}

/** What copying this file would do. Saves nothing. */
export async function previewDripJobsImport(actor: Actor, raw: string) {
  ownerOnly(actor);
  const file = parse(raw);
  await bulldog(db as unknown as Tx);
  return (await plan(db as unknown as Tx, file)).summary;
}

export async function importDripJobs(actor: Actor, raw: string) {
  ownerOnly(actor);
  const file = parse(raw);
  const userId = actorUserId(actor);
  return db.$transaction(
    async (tx) => {
      // One copy at a time, so a double click can't add everything twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('dripjobs-import'))`;
      const company = await bulldog(tx);
      const p = await plan(tx, file);
      const byRef = new Map(file.customers.map((c) => [c.ref, c]));
      const quoteOfJob = new Map(file.quotes.map((q) => [q.jobRef, q]));

      // Customers: new ones get their address, lead source and DripJobs start date; existing ones are left as they are.
      const made = new Set<string>();
      for (const c of file.customers) {
        const m = p.customers.get(c.ref)!;
        if (m.kind === "already" || made.has(m.id)) continue;
        if (m.kind === "new") {
          made.add(m.id);
          await tx.customer.create({
            data: {
              id: m.id,
              importRef: c.ref,
              name: c.name,
              phone: normalizePhone(c.phone),
              email: normalizeEmail(c.email),
              notes: [c.source ? `Lead source: ${c.source}` : "", "Copied from DripJobs"].filter(Boolean).join("\n"),
              leadSource: (c.source ?? "").slice(0, 200),
              ...(c.since ? { createdAt: day(c.since) } : {}),
            },
          });
          if (c.street)
            await tx.property.create({
              data: { customerId: m.id, street: c.street, unit: c.unit, city: c.city || "Cincinnati", state: (c.state && /^[A-Za-z]{2}$/.test(c.state) ? c.state : "OH").toUpperCase(), zip: c.zip },
            });
          await tx.activity.create({ data: { type: "customer_created", customerId: m.id, body: "Copied from DripJobs", userId } });
        }
      }

      for (const { c, n } of p.notes) {
        const at = n.at ? new Date(n.at) : null;
        await tx.activity.create({
          data: {
            type: "note",
            importRef: noteRef(c.ref, n),
            customerId: p.customers.get(c.ref)!.id,
            body: n.text,
            data: { source: "dripjobs", category: n.category },
            userId: null,
            ...(at && !Number.isNaN(at.getTime()) ? { createdAt: at } : {}),
          },
        });
      }

      for (const j of p.jobs) {
        const customerId = p.customers.get(j.customerRef)!.id;
        const c = byRef.get(j.customerRef)!;
        const property = c.street ? await tx.property.findFirst({ where: { customerId, street: { equals: c.street, mode: "insensitive" } }, select: { id: true } }) : null;
        const number = `${company.jobPrefix}-${await nextNumber(tx, `job_${company.id}`)}`;
        const proposalLines = j.proposal?.items.map((i) => `- ${i.description}: ${i.qty} × $${(i.unitCents / 100).toFixed(2)}${i.taxCents ? ` + $${(i.taxCents / 100).toFixed(2)} tax` : ""}`) ?? [];
        const notes = [
          `Copied from DripJobs${j.stage ? ` (stage: ${j.stage})` : ""}.`,
          j.signedOn ? `Proposal signed ${j.signedOn}.` : "",
          j.proposal ? `DripJobs proposal #${j.proposal.number}${j.proposal.date ? ` from ${j.proposal.date}` : ""}:\n${proposalLines.join("\n")}` : "",
          j.flag ?? "",
        ]
          .filter(Boolean)
          .join("\n");
        const job = await tx.job.create({
          data: {
            companyId: company.id,
            importRef: j.ref,
            number,
            customerId,
            propertyId: property?.id ?? null,
            title: j.title,
            status: j.status,
            totalCents: j.contractCents,
            depositCents: 0,
            startDate: j.startDate,
            endDate: j.endDate,
            notes,
            completedAt: j.status === "completed" ? day(j.endDate ?? j.invoices[0]?.issuedOn ?? new Date().toISOString().slice(0, 10)) : null,
            ...(j.proposal?.date ? { createdAt: day(j.proposal.date) } : j.invoices[0] ? { createdAt: day(j.invoices[0].issuedOn) } : {}),
          },
        });
        await tx.activity.create({ data: { type: "job_created", jobId: job.id, body: `Job ${number} copied from DripJobs`, userId } });

        for (const i of j.invoices) {
          const invNumber = `${company.jobPrefix}-INV-${await nextNumber(tx, `invoice_${company.id}`)}`;
          const inv = await tx.invoice.create({
            data: {
              companyId: company.id,
              jobId: job.id,
              importRef: i.ref,
              number: invNumber,
              token: randomToken(),
              status: "sent",
              title: j.title,
              issuedOn: i.issuedOn,
              dueOn: i.dueOn,
              taxCents: i.taxCents,
              notes: `DripJobs invoice #${i.number}`,
              sentAt: day(i.issuedOn),
              createdByName: "Copied from DripJobs",
              createdAt: day(i.issuedOn),
              items: { create: i.items.map((it, n) => ({ sortOrder: n, description: it.description, details: invoiceLineDetails(quoteOfJob.get(j.ref), it.description), qty: it.qty, unitCents: it.unitCents })) },
            },
          });
          for (const pay of i.payments)
            await tx.invoicePayment.create({
              data: { invoiceId: inv.id, importRef: pay.ref, amountCents: pay.amountCents, paidOn: pay.paidOn, method: pay.method, reference: pay.reference, addedByName: "Copied from DripJobs" },
            });
          await tx.activity.create({ data: { type: "invoice_created", jobId: job.id, body: `Invoice ${invNumber} copied from DripJobs invoice #${i.number}`, userId } });
        }
      }
      // Deals last, so the estimates they point to exist. Each estimate belongs to one deal at most.
      for (const d of p.deals) {
        const customerId = p.customers.get(d.customerRef)!.id;
        const property = await tx.property.findFirst({ where: { customerId }, orderBy: { createdAt: "asc" }, select: { id: true } });
        const job = d.jobRef ? await tx.job.findUnique({ where: { importRef: d.jobRef }, select: { id: true, deal: { select: { id: true } } } }) : null;
        const at = d.appointment ? new Date(d.appointment.at) : null;
        const deal = await tx.deal.create({
          data: {
            companyId: company.id,
            importRef: d.ref,
            customerId,
            propertyId: property?.id ?? null,
            title: d.title,
            stage: d.stage,
            source: d.source,
            valueCents: d.valueCents,
            appointmentAt: at,
            appointmentType: d.appointment?.type ?? "",
            appointmentWith: d.appointment?.with ?? "",
            jobId: job && !job.deal ? job.id : null,
            notes: "Copied from DripJobs",
            ...(d.createdOn ? { createdAt: day(d.createdOn) } : {}),
            ...(d.updatedOn ? { updatedAt: day(d.updatedOn) } : {}),
          },
        });
        await tx.activity.create({
          data: { type: "deal_created", dealId: deal.id, customerId, body: `Deal copied from DripJobs (${DEAL_STAGE_LABEL[d.stage]})`, userId, ...(d.createdOn ? { createdAt: day(d.createdOn) } : {}) },
        });
      }
      // Proposals last: their jobs (and deals) exist by now. Copied as they stand in DripJobs: an approved one
      // doesn't schedule the job, win the deal or draft a deposit invoice again (that already happened there).
      for (const q of p.quotes) {
        const job = await tx.job.findUnique({ where: { importRef: q.jobRef }, select: { id: true, companyId: true, customer: { select: { name: true } }, deal: { select: { id: true } } } });
        if (!job || job.companyId !== company.id) throw new ValidationError(`DripJobs proposal ${q.number ?? q.title}: its job isn't in the CRM yet`);
        const taken = q.number ? await tx.quote.findUnique({ where: { number: q.number }, select: { id: true } }) : null;
        const number = q.number && !taken ? q.number : `${company.jobPrefix}-P-${await nextNumber(tx, `quote_${company.id}`)}`;
        const when = q.date ? day(q.date) : new Date();
        const quote = await tx.quote.create({
          data: {
            companyId: company.id,
            jobId: job.id,
            importRef: q.ref,
            number,
            token: randomToken(),
            status: q.status,
            displayName: q.title,
            taxRateBps: q.taxRateBps,
            depositBps: q.depositBps,
            ...Object.fromEntries(QUOTE_FLAGS.map((k) => [k, q.flags[k] ?? (k === "allowReject" || k === "allowChanges")])),
            terms: q.terms,
            sentAt: when,
            createdByName: "Copied from DripJobs",
            createdAt: when,
            ...(q.status === "rejected" ? { rejectedAt: when, rejectReason: "Declined in DripJobs" } : {}),
          },
        });
        const keys = new Map<string, string>();
        for (const [n, pk] of q.packages.entries()) {
          const made = await tx.quotePackage.create({ data: { quoteId: quote.id, sortOrder: n, name: pk.name, description: pk.description, priceCents: pk.priceCents, taxManual: pk.taxManual, hideNotIncluded: pk.hideNotIncluded } });
          keys.set(pk.key, made.id);
        }
        await tx.quoteItem.createMany({
          data: q.items.map((i, sortOrder) => ({
            quoteId: quote.id,
            sortOrder,
            packageId: i.packageKey ? keys.get(i.packageKey)! : null,
            name: i.name,
            description: i.description,
            qty: i.qty,
            unit: i.unit,
            unitCents: i.unitCents,
            taxable: i.taxable,
            optional: i.optional,
            textOnly: i.textOnly,
          })),
        });
        if (q.accepted)
          await tx.quote.update({
            where: { id: quote.id },
            data: {
              acceptedAt: q.accepted.on ? day(q.accepted.on) : when,
              acceptedPackageId: q.accepted.packageKey ? keys.get(q.accepted.packageKey)! : null,
              acceptedOptionIds: [],
              acceptedTotalCents: q.accepted.totalCents,
              signatureMethod: "dripjobs",
              signerName: job.customer?.name ?? "",
            },
          });
        if (q.dealRef && !job.deal) {
          const deal = await tx.deal.findUnique({ where: { importRef: q.dealRef }, select: { id: true, companyId: true, jobId: true } });
          if (deal && deal.companyId === company.id && !deal.jobId) await tx.deal.update({ where: { id: deal.id }, data: { jobId: job.id } });
        }
        await tx.activity.create({ data: { type: "quote_created", jobId: job.id, quoteId: quote.id, body: `Proposal ${number} copied from DripJobs`, userId, createdAt: when } });
      }
      // Change orders, also for proposals copied before. Accepted ones were already in DripJobs' job total.
      for (const { quoteRef, c } of p.changeOrders) {
        const quote = await tx.quote.findUnique({ where: { importRef: quoteRef }, select: { id: true, jobId: true, companyId: true, job: { select: { customer: { select: { name: true } } } } } });
        if (!quote || quote.companyId !== company.id) continue;
        const taken = c.number ? await tx.changeOrder.findUnique({ where: { number: c.number }, select: { id: true } }) : null;
        const number = c.number && !taken ? c.number : `${company.jobPrefix}-CO-${await nextNumber(tx, `change_order_${company.id}`)}`;
        const created = c.createdOn ? day(c.createdOn) : new Date();
        const totals = changeOrderTotals(c.items, c.taxRateBps);
        const co = await tx.changeOrder.create({
          data: {
            companyId: company.id,
            quoteId: quote.id,
            jobId: quote.jobId,
            importRef: c.ref,
            number,
            token: randomToken(),
            status: c.status,
            taxRateBps: c.taxRateBps,
            createdByName: "Copied from DripJobs",
            createdAt: created,
            sentAt: c.status === "draft" ? null : created,
            ...(c.status === "accepted" ? { acceptedAt: c.acceptedOn ? day(c.acceptedOn) : created, acceptedTotalCents: totals.totalCents, signatureMethod: "dripjobs", signerName: quote.job.customer?.name ?? "" } : {}),
            ...(c.status === "cancelled" ? { cancelledAt: created } : {}),
            items: { create: c.items.map((i, sortOrder) => ({ ...i, sortOrder })) },
          },
        });
        await tx.activity.create({ data: { type: "change_order_created", jobId: quote.jobId, quoteId: quote.id, changeOrderId: co.id, body: `Change order ${number} copied from DripJobs`, userId, createdAt: created } });
      }
      if (p.quotes.length && file.quoteTerms && !company.quoteTerms.trim()) await tx.company.update({ where: { id: company.id }, data: { quoteTerms: file.quoteTerms } });
      return p.summary;
    },
    { timeout: 120_000 },
  );
}
