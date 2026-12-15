// Bulldog's Metrics and Reports (owner; DripJobs "Metrics"). Worked out from the records each time, nothing stored or sent.
// A sale = an approved proposal or change order (as Home's "Sold") plus sent invoices for jobs that never had an approved
// proposal. Shapes, columns and dates: lib/metrics.ts.

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { CONTACT_KIND_LABEL, contactKindOf, customerSource } from "@/lib/customer-source";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { invoiceSums } from "@/lib/invoice-labels";
import { JOB_COLUMN_LABEL, jobColumn } from "@/lib/job-stages";
import { REPORTS, addUp, amountBand, percentOf, reportHref, spanBefore, type FilterKey, type MetricRow, type ReportKey, type ReportQuery, type Span } from "@/lib/metrics";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { ITEM_KINDS, QUOTE_STATUS_LABEL, includedItems, itemCents, optionalItems, packageOf, quoteTotals } from "@/lib/quote-math";
import { ForbiddenError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";
import { addDaysYmd, easternMidnight, easternYmd } from "./dispatch";

async function check(actor: Actor, companyId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Metrics are for the owner");
  requireCompany(actor, companyId);
  const c = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { kind: true } });
  if (c.kind !== "remodel") throw new ValidationError("Metrics are for Bulldog");
}

const instants = (s: Span | null) => (s ? { gte: easternMidnight(s.from), lt: easternMidnight(addDaysYmd(s.to, 1)) } : { not: null });
const total = <T>(rows: T[], pick: (r: T) => number) => rows.reduce((s, r) => s + pick(r), 0);

const NO_SOURCE = "Not noted";
const NOBODY = "Nobody";
const NO_ZIP = "No ZIP code";
const NO_CREW = "No crew";

const person = { select: { id: true, name: true, email: true, phone: true, leadSource: true, notes: true, owner: { select: { name: true } } } } as const;
const jobInclude = {
  customer: person,
  property: { select: { zip: true } },
  crew: { select: { name: true } },
  labels: { select: { name: true } },
  deal: { select: { id: true, title: true, stage: true, source: true, appointmentAt: true, owner: { select: { name: true } }, labels: { select: { name: true } } } },
} satisfies Prisma.JobInclude;
type JobFacts = Prisma.JobGetPayload<{ include: typeof jobInclude }>;

type Line = { name: string; type: string; qty: number; cents: number };
type Sale = {
  key: string;
  record: "Deal" | "Change order" | "Invoice";
  acceptance: string;
  date: string;
  title: string;
  cents: number;
  href: string;
  lines: Line[];
} & ReturnType<typeof jobFacts>;

/** What every report says about a job: who, where from, who sold it. */
function jobFacts(j: JobFacts, over: { salesperson?: string; zip?: string | null } = {}) {
  return {
    jobId: j.id,
    job: j.number ?? j.title,
    jobTitle: j.title,
    contact: j.customer?.name ?? "",
    email: j.customer?.email ?? "",
    phone: j.customer?.phone ? formatPhone(j.customer.phone) : "",
    source: j.deal?.source || (j.customer && customerSource(j.customer)) || NO_SOURCE,
    owner: j.deal?.owner?.name || over.salesperson || j.customer?.owner?.name || NOBODY,
    zip: (over.zip || j.property?.zip || "").slice(0, 5) || NO_ZIP,
    crew: j.crew?.name ?? NO_CREW,
    labels: [...new Set([...j.labels, ...(j.deal?.labels ?? [])].map((l) => l.name))],
    deal: j.deal,
    status: j.status === "cancelled" ? "Cancelled" : ((k) => (k ? JOB_COLUMN_LABEL[k] : ""))(jobColumn(j)),
    scheduled: j.startDate ?? "",
  };
}

const quoteInclude = { items: true, packages: true, milestones: true, property: { select: { zip: true } }, job: { include: jobInclude } } satisfies Prisma.QuoteInclude;
type QuoteFacts = Prisma.QuoteGetPayload<{ include: typeof quoteInclude }>;

/** What the customer picked, line by line. A package with a typed price is one line. */
function quoteLines(q: QuoteFacts): Line[] {
  const pkg = packageOf(q, q.acceptedPackageId);
  const fixed = pkg && pkg.priceCents !== null ? pkg.id : null;
  const items = [...includedItems(q.items, pkg?.id ?? null).filter((i) => !fixed || i.packageId !== fixed), ...optionalItems(q.items, pkg?.id ?? null).filter((i) => q.acceptedOptionIds.includes(i.id))];
  return [
    ...(fixed ? [{ name: q.packages.find((p) => p.id === fixed)!.name, type: "Package", qty: 1, cents: pkg!.priceCents! }] : []),
    ...items.filter((i) => !i.textOnly).map((i) => ({ name: i.name, type: ITEM_KINDS[i.kind as keyof typeof ITEM_KINDS] ?? ITEM_KINDS.service, qty: i.qty, cents: itemCents(i) })),
  ];
}
const acceptanceOf = (method: string | null) => (method === "staff" ? "Approved without signature" : "Approved by customer");

async function loadSales(companyId: string, span: Span | null): Promise<Sale[]> {
  const at = instants(span);
  const today = easternYmd(new Date());
  const [quotes, changes, invoices] = await Promise.all([
    db.quote.findMany({ where: { companyId, acceptedAt: at }, include: quoteInclude }),
    db.changeOrder.findMany({ where: { companyId, acceptedAt: at }, include: { items: true, quote: { select: { salesperson: true, property: { select: { zip: true } } } }, job: { include: jobInclude } } }),
    db.invoice.findMany({
      where: { companyId, status: "sent", quoteId: null, ...(span ? { issuedOn: { gte: span.from, lte: span.to } } : {}), job: { quotes: { none: { acceptedAt: { not: null } } } } },
      include: { items: true, payments: true, adjustments: true, salesperson: { select: { name: true } }, property: { select: { zip: true } }, job: { include: jobInclude } },
    }),
  ]);
  const rows: Sale[] = [
    ...quotes.map((q) => ({
      ...jobFacts(q.job, { salesperson: q.salesperson, zip: q.property?.zip }),
      key: q.id, record: "Deal" as const, acceptance: acceptanceOf(q.signatureMethod), date: easternYmd(q.acceptedAt!), title: q.displayName || q.job.title, cents: q.acceptedTotalCents ?? 0, href: `/quotes/${q.id}`, lines: quoteLines(q),
    })),
    ...changes.map((c) => ({
      ...jobFacts(c.job, { salesperson: c.quote.salesperson, zip: c.quote.property?.zip }),
      key: c.id, record: "Change order" as const, acceptance: acceptanceOf(c.signatureMethod), date: easternYmd(c.acceptedAt!), title: `${c.job.title}, ${c.title || c.number}`, cents: c.acceptedTotalCents ?? 0, href: `/change-orders/${c.id}`,
      lines: c.items.map((i) => ({ name: i.name, type: "Change order", qty: i.qty, cents: Math.round(i.qty * i.unitCents) })),
    })),
    ...invoices.map((i) => ({
      ...jobFacts(i.job, { salesperson: i.salesperson?.name, zip: i.property?.zip }),
      key: i.id, record: "Invoice" as const, acceptance: "Invoice without a proposal", date: i.issuedOn, title: i.title || i.job.title, cents: invoiceSums(i, today).totalCents, href: `/invoices/${i.id}`,
      lines: i.items.map((x) => ({ name: x.description.split("\n")[0]!.trim() || "Invoice line", type: "Invoice line", qty: x.qty, cents: Math.round(x.qty * x.unitCents) })),
    })),
  ];
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/** Contacts added in the period that have anything with this company. Contacts are shared, so the rest could be Degree's. */
async function loadLeads(companyId: string, span: Span | null) {
  const rows = await db.customer.findMany({
    where: { ...(span ? { createdAt: instants(span) as { gte: Date; lt: Date } } : {}), OR: [{ deals: { some: { companyId } } }, { jobs: { some: { companyId } } }, { appointments: { some: { companyId } } }] },
    include: {
      owner: { select: { name: true } },
      deals: { where: { companyId }, orderBy: { createdAt: "asc" }, include: { labels: { select: { name: true } }, owner: { select: { name: true } } } },
      appointments: { where: { companyId }, orderBy: { start: "asc" }, select: { start: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((c) => {
    const deal = c.deals[0] ?? null;
    const booked = [...c.deals.flatMap((d) => (d.appointmentAt ? [d.appointmentAt] : [])), ...c.appointments.map((a) => a.start)].sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    return {
      id: c.id,
      contact: c.name,
      email: c.email ?? "",
      phone: c.phone ? formatPhone(c.phone) : "",
      source: customerSource(c) || deal?.source || NO_SOURCE,
      owner: deal?.owner?.name ?? c.owner?.name ?? NOBODY,
      labels: [...new Set(c.deals.flatMap((d) => d.labels.map((l) => l.name)))],
      deal,
      created: easternYmd(c.createdAt),
      appt: booked ? easternYmd(booked) : "",
      status: c.deals.some((d) => d.stage === "won") ? "Won" : booked ? "Scheduled" : deal && c.deals.every((d) => d.archivedAt) ? "Archived" : "Open",
    };
  });
}

async function loadProposals(companyId: string, span: Span | null) {
  const quotes = await db.quote.findMany({ where: { companyId, status: { in: ["sent", "accepted", "rejected"] }, sentAt: instants(span) }, include: quoteInclude, orderBy: { sentAt: "desc" } });
  return quotes.map((q) => ({
    ...jobFacts(q.job, { salesperson: q.salesperson, zip: q.property?.zip }),
    id: q.id,
    number: q.number,
    sent: easternYmd(q.sentAt!),
    won: q.status === "accepted",
    quoteStatus: QUOTE_STATUS_LABEL[q.status],
    cents: q.acceptedTotalCents ?? quoteTotals(q).totalCents,
    acceptance: q.status === "accepted" ? acceptanceOf(q.signatureMethod) : "",
  }));
}

/** Visits and appointments on the calendar in the period, by the kind of customer. */
async function loadAppointments(companyId: string, span: Span) {
  const at = instants(span) as { gte: Date; lt: Date };
  const customer = { select: { contactKind: true, type: true } } as const;
  const [visits, others] = await Promise.all([db.deal.findMany({ where: { companyId, appointmentAt: at }, select: { customer } }), db.appointment.findMany({ where: { companyId, start: at }, select: { customer } })]);
  return addUp([...visits, ...others], (a) => CONTACT_KIND_LABEL[contactKindOf(a.customer)], () => 1);
}

// ---- Metrics page --------------------------------------------------------------------------------

async function figures(companyId: string, span: Span) {
  const [sales, leads, proposals] = await Promise.all([loadSales(companyId, span), loadLeads(companyId, span), loadProposals(companyId, span)]);
  // A change order adds money to a job already won; two invoices for one job are one win.
  const won = new Set(sales.filter((s) => s.record !== "Change order").map((s) => (s.record === "Deal" ? s.key : s.jobId))).size;
  const salesCents = total(sales, (s) => s.cents);
  return {
    sales,
    leads,
    proposals,
    sums: {
      salesCents,
      won,
      averageCents: won ? Math.round(salesCents / won) : 0,
      leads: leads.length,
      setRate: percentOf(leads.filter((l) => l.appt).length, leads.length),
      closeRate: percentOf(proposals.filter((p) => p.won).length, proposals.length),
      proposals: proposals.length,
    },
  };
}

export type MetricCard = { id: string; title: string; about: string; first: string; valueLabel: string; shareLabel: string; kind: "money" | "count" | "rate"; totalLabel: string; total: number; href: string; rows: MetricRow[] };

export async function salesMetrics(actor: Actor, companyId: string, span: Span) {
  await check(actor, companyId);
  const before = spanBefore(span);
  const [now, then, appointments] = await Promise.all([figures(companyId, span), before ? figures(companyId, before) : null, loadAppointments(companyId, span)]);
  const { sales, leads, proposals, sums } = now;

  const shares = (rows: { label: string; value: number }[], report: ReportKey, filter: FilterKey): MetricRow[] => {
    const all = total(rows, (r) => r.value);
    return rows.map((r) => ({ ...r, share: all > 0 ? percentOf(r.value, all) : null, href: reportHref(report, span, { [filter]: r.label }) }));
  };
  const rates = <T,>(rows: T[], label: (r: T) => string, hit: (r: T) => boolean, href: (label: string) => string): MetricRow[] =>
    addUp(rows, label, (r) => (hit(r) ? 1 : 0)).map((r) => {
      const of = rows.filter((x) => label(x) === r.label).length;
      return { ...r, of, share: percentOf(r.value, of), href: href(r.label) };
    });
  const salesBy = (id: string, title: string, about: string, first: string, filter: "source" | "owner" | "zip" | "crew"): MetricCard => ({
    id, title, about, first, valueLabel: "Amount", shareLabel: "Share", kind: "money", totalLabel: "Total", total: sums.salesCents, href: reportHref("sales", span), rows: shares(addUp(sales, (s) => s[filter], (s) => s.cents), "sales", filter),
  });
  const wonCount = proposals.filter((p) => p.won).length;
  const closingBy = (id: string, title: string, first: string, filter: "source" | "owner" | "zip"): MetricCard => ({
    id, title, about: "Of the proposals sent in this period, how many were approved, whenever that happened.", first, valueLabel: "Won", shareLabel: "Close rate", kind: "rate", totalLabel: "Total won", total: wonCount, href: reportHref("proposals", span),
    rows: rates(proposals, (p) => p[filter], (p) => p.won, (v) => reportHref("proposals", span, { [filter]: v })),
  });

  const lines = sales.flatMap((s) => s.lines);
  const products = shares(addUp(lines, (l) => l.name, (l) => l.cents), "production", "product");
  // The lines are before discounts and tax; the difference is its own row, so the card adds up to total sales.
  const rest = sums.salesCents - total(lines, (l) => l.cents);
  const cards: MetricCard[] = [
    { id: "leads-source", title: "Leads by source", about: "New contacts added in this period, by where they came from.", first: "Source", valueLabel: "Leads", shareLabel: "Share", kind: "count", totalLabel: "Total", total: leads.length, href: reportHref("leads", span), rows: shares(addUp(leads, (l) => l.source, () => 1), "leads", "source") },
    { id: "leads-appointments", title: "Leads to appointments", about: "Of the contacts added in this period, how many were booked, whenever that happened.", first: "Source", valueLabel: "Booked", shareLabel: "Set rate", kind: "rate", totalLabel: "Total booked", total: leads.filter((l) => l.appt).length, href: reportHref("leads", span, { appt: "Yes" }), rows: rates(leads, (l) => l.source, (l) => Boolean(l.appt), (v) => reportHref("leads", span, { source: v })) },
    salesBy("sales-source", "Sales by source", "What was sold in this period, by lead source.", "Source", "source"),
    closingBy("closing-source", "Closing ratio by source", "Source", "source"),
    salesBy("sales-person", "Sales by salesperson", "What was sold in this period, by the deal's salesperson.", "Salesperson", "owner"),
    closingBy("closing-person", "Closing ratio by salesperson", "Salesperson", "owner"),
    salesBy("sales-zip", "Sales by ZIP code", "What was sold in this period, by the job's ZIP code.", "ZIP code", "zip"),
    closingBy("closing-zip", "Closing ratio by ZIP code", "ZIP code", "zip"),
    salesBy("sales-crew", "Sales by crew", "What was sold in this period, by the crew on the job.", "Crew", "crew"),
    {
      id: "sales-product", title: "Sales by product", about: "The lines of what was sold in this period. Discounts and tax are on their own row.", first: "Product or service", valueLabel: "Amount", shareLabel: "Share", kind: "money", totalLabel: "Total", total: sums.salesCents, href: reportHref("production", span),
      rows: [...products.map((r) => ({ ...r, share: sums.salesCents > 0 ? percentOf(r.value, sums.salesCents) : null })), ...(rest ? [{ label: "Discounts and tax", value: rest, share: null, href: null }] : [])],
    },
  ];
  return { sums, before: then?.sums ?? null, appointments: { total: total(appointments, (a) => a.value), kinds: appointments }, cards, insights: insights(sums, then?.sums ?? null, cards) };
}
type Sums = Awaited<ReturnType<typeof figures>>["sums"];

/** Plain sentences from the same figures. */
function insights(s: Sums, b: Sums | null, cards: MetricCard[]): string[] {
  const money = (c: number) => formatCents(c, { cents: false });
  const top = (id: string) => cards.find((c) => c.id === id)!.rows.find((r) => r.value > 0 && r.label !== NO_SOURCE && r.label !== NOBODY);
  const missing = cards.find((c) => c.id === "sales-source")!.rows.find((r) => r.label === NO_SOURCE && r.value > 0);
  const out: string[] = [];
  const bySale = top("sales-source");
  const byLead = top("leads-source");
  const best = top("sales-person");
  if (bySale) out.push(`${bySale.label} brought in the most sales: ${money(bySale.value)} of ${money(s.salesCents)}.`);
  if (byLead) out.push(`${byLead.label} brought in the most leads: ${byLead.value} of ${s.leads}.`);
  if (best) out.push(`${best.label} sold the most: ${money(best.value)}.`);
  if (missing) out.push(`${money(missing.value)} in sales has no lead source.`);
  if (s.proposals) out.push(`${s.closeRate}% of the proposals sent were approved.`);
  if (s.leads) out.push(`${s.setRate}% of new leads were booked.`);
  if (b) {
    if (b.salesCents || s.salesCents) {
      const diff = s.salesCents - b.salesCents;
      out.push(diff === 0 ? "Sales are the same as in the period before." : `Sales are ${diff > 0 ? "up" : "down"} ${money(Math.abs(diff))} from the period before (${money(b.salesCents)}).`);
    }
    if (b.leads || s.leads) out.push(s.leads === b.leads ? `Leads are the same as in the period before (${b.leads}).` : `Leads are ${s.leads > b.leads ? "up" : "down"} from ${b.leads} to ${s.leads}.`);
  }
  return out;
}

// ---- Reports -------------------------------------------------------------------------------------

export type ReportRow = { key: string; href: string; cells: Record<string, string | number>; facets: Partial<Record<FilterKey, string | string[]>> };

async function reportRows(companyId: string, key: ReportKey, span: Span | null): Promise<ReportRow[]> {
  if (key === "leads")
    return (await loadLeads(companyId, span)).map((l) => ({
      key: l.id,
      href: l.deal ? `/sales/${l.deal.id}` : `/customers/${l.id}`,
      cells: { contact: l.contact, email: l.email, phone: l.phone, source: l.source, labels: l.labels.join(", "), owner: l.owner, deal: l.deal?.title ?? "", created: l.created, appt: l.appt, status: l.status },
      facets: { owner: l.owner, label: l.labels, source: l.source, appt: l.appt ? "Yes" : "No", status: l.status },
    }));
  if (key === "proposals") {
    const rows = await loadProposals(companyId, span);
    const [messages, stages] = await Promise.all([
      db.outboundMessage.findMany({ where: { companyId, kind: "quote", status: "sent", recordId: { in: rows.map((r) => r.id) } }, select: { recordId: true, channel: true, createdById: true }, orderBy: { sentAt: "asc" } }),
      db.user.findMany({ select: { id: true, name: true } }),
    ]);
    const names = new Map(stages.map((u) => [u.id, u.name]));
    return rows.map((p) => {
      const sent = messages.filter((m) => m.recordId === p.id);
      const ways = new Set(sent.map((m) => (m.channel === "email" ? "Email" : "Text")));
      const appt = p.deal?.appointmentAt ? "Yes" : "No";
      const stage = p.deal ? DEAL_STAGE_LABEL[p.deal.stage] : "No deal";
      return {
        key: p.id,
        href: `/quotes/${p.id}`,
        cells: { number: p.number, contact: p.contact, email: p.email, phone: p.phone, owner: p.owner, deal: p.deal?.title ?? p.jobTitle, source: p.source, sent: p.sent, sentBy: (sent[0]?.createdById && names.get(sent[0].createdById)) || "", appt, status: p.quoteStatus, value: p.cents, delivery: [...ways].join(" and ") || "Link", acceptance: p.acceptance },
        facets: { owner: p.owner, label: p.labels, source: p.source, zip: p.zip, stage, appt, amount: amountBand(p.cents), status: p.quoteStatus, acceptance: p.acceptance || "Not approved" },
      };
    });
  }
  const sales = await loadSales(companyId, span);
  const who = (s: Sale) => ({ contact: s.contact, email: s.email, phone: s.phone, owner: s.owner, source: s.source });
  if (key === "closed")
    return sales.filter((s) => s.record === "Deal").map((s) => ({
      key: s.key,
      href: s.href,
      cells: { ...who(s), deal: s.deal?.title ?? s.title, zip: s.zip, status: QUOTE_STATUS_LABEL.accepted, date: s.date, value: s.cents, job: s.job },
      facets: { owner: s.owner, label: s.labels, source: s.source, zip: s.zip },
    }));
  if (key === "sales")
    return sales.map((s) => ({
      key: s.key,
      href: s.href,
      cells: { ...who(s), deal: s.title, value: s.cents, zip: s.zip, crew: s.crew, status: s.status, scheduled: s.scheduled, date: s.date, record: s.record },
      facets: { owner: s.owner, label: s.labels, source: s.source, zip: s.zip, crew: s.crew, record: s.record, acceptance: s.acceptance },
    }));
  return sales.flatMap((s) =>
    s.lines.map((l, n) => ({
      key: `${s.key}-${n}`,
      href: s.href,
      cells: { ...who(s), deal: s.title, type: l.type, product: l.name, qty: l.qty, value: l.cents, date: s.date, status: s.status },
      facets: { owner: s.owner, label: s.labels, source: s.source, product: l.name, type: l.type },
    })),
  );
}

/** One report: its rows after the filters, the total, and what each filter can be set to. */
export async function runReport(actor: Actor, companyId: string, key: ReportKey, q: ReportQuery) {
  await check(actor, companyId);
  const all = await reportRows(companyId, key, q.span);
  const values = (r: ReportRow, f: FilterKey) => [r.facets[f] ?? []].flat();
  const options = Object.fromEntries(
    REPORTS[key].filters.map((f) => [f, [...new Set([...all.flatMap((r) => values(r, f)), ...(q.filters[f] ? [q.filters[f]] : [])])].sort((a, b) => (f === "amount" ? bandOrder(a) - bandOrder(b) : a.localeCompare(b)))]),
  ) as Partial<Record<FilterKey, string[]>>;
  const rows = all.filter((r) => Object.entries(q.filters).every(([f, want]) => values(r, f as FilterKey).includes(want!)));
  const hasValue = REPORTS[key].columns.some((c) => c.key === "value");
  return { rows, options, totalCents: hasValue ? total(rows, (r) => Number(r.cells.value)) : null };
}
const bandOrder = (label: string) => Number(label.replace(/^Under.*/, "0").replace(/[$,]/g, "").split(" ")[0]);

/** The same rows for a spreadsheet. */
export async function reportExport(actor: Actor, companyId: string, key: ReportKey, q: ReportQuery): Promise<(string | number)[][]> {
  const { rows } = await runReport(actor, companyId, key, q);
  const columns = REPORTS[key].columns;
  return [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => ("kind" in c && c.kind === "money" ? (Number(r.cells[c.key]) / 100).toFixed(2) : (r.cells[c.key] ?? ""))))];
}
