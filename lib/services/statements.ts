// Customer statements (Bulldog, DripJobs "Send Statement Via Email / Text", "Download Statement PDF").
// "current" lists the customer's open invoices; "range" lists every invoice dated in a period with the payments in it.
// A Statement row only keeps what was asked for: the figures come from the invoices each time it is opened.

import { z } from "zod";
import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { invoiceSums } from "@/lib/invoice-labels";
import { NotFoundError, ValidationError, canWorkIn, type Actor } from "./actor";
import { requireCompany } from "./companies";
import { getCustomer } from "./customers";
import { easternYmd } from "./dispatch";

export const STATEMENT_KIND_LABEL = { current: "Current (open invoices)", range: "Date range (all invoices in the period)" } as const;
export type StatementKind = keyof typeof STATEMENT_KIND_LABEL;

const ymd = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const input = z.discriminatedUnion("kind", [z.object({ kind: z.literal("current") }), z.object({ kind: z.literal("range"), fromOn: ymd, toOn: ymd })]);
export type StatementInput = z.input<typeof input>;

export const statementLink = (token: string) => `${clientUrl()}/s/${token}`;
const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);

export async function createStatement(actor: Actor, companyId: string, customerId: string, raw: StatementInput) {
  const i = input.parse(raw);
  requireCompany(actor, companyId);
  if ((await db.company.findUniqueOrThrow({ where: { id: companyId } })).kind !== "remodel") throw new ValidationError("Statements are for Bulldog customers");
  await getCustomer(actor, customerId);
  if (i.kind === "range" && i.toOn < i.fromOn) throw new ValidationError("The end date is before the start date");
  const st = await db.statement.create({
    data: { companyId, customerId, kind: i.kind, fromOn: i.kind === "range" ? i.fromOn : null, toOn: i.kind === "range" ? i.toOn : null, token: randomToken(), createdByName: nameOf(actor) },
  });
  return st;
}

export async function listStatements(actor: Actor, companyId: string, customerId: string) {
  requireCompany(actor, companyId);
  await getCustomer(actor, customerId);
  const rows = await db.statement.findMany({ where: { companyId, customerId }, orderBy: { createdAt: "desc" }, take: 20 });
  return rows.map((s) => ({ ...s, link: statementLink(s.token) }));
}

/** The statement with its figures, worked out now. */
async function build(st: { id: string; companyId: string; customerId: string; kind: string; fromOn: string | null; toOn: string | null; token: string; createdAt: Date }) {
  const today = easternYmd(new Date());
  const [company, customer, invoices] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: st.companyId } }),
    db.customer.findUniqueOrThrow({ where: { id: st.customerId }, include: { properties: { orderBy: { createdAt: "asc" }, take: 1 } } }),
    db.invoice.findMany({
      where: { companyId: st.companyId, status: "sent", job: { customerId: st.customerId }, ...(st.kind === "range" ? { issuedOn: { gte: st.fromOn!, lte: st.toOn! } } : {}) },
      include: { items: true, payments: { orderBy: [{ paidOn: "asc" }, { createdAt: "asc" }] }, adjustments: true, job: { select: { title: true, number: true } } },
      orderBy: [{ issuedOn: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  const rows = invoices
    .map((inv) => ({ id: inv.id, number: inv.number, title: inv.title || inv.job.title, issuedOn: inv.issuedOn, dueOn: inv.dueOn, link: `${clientUrl()}/i/${inv.token}`, payments: inv.payments, ...invoiceSums(inv, today) }))
    .filter((r) => st.kind === "range" || r.balanceCents > 0);
  // Payments shown: on a range statement those received in the period; on a current one, those on the open invoices.
  const payments = rows
    .flatMap((r) => r.payments.map((p) => ({ id: p.id, invoiceNumber: r.number, paidOn: p.paidOn, method: p.method, reference: p.reference, amountCents: p.amountCents - p.refundedCents, isDeposit: p.isDeposit })))
    .filter((p) => st.kind !== "range" || (p.paidOn >= st.fromOn! && p.paidOn <= st.toOn!))
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn));
  const totals = {
    billedCents: rows.reduce((s, r) => s + r.totalCents, 0),
    paidCents: rows.reduce((s, r) => s + r.paidCents, 0),
    balanceCents: rows.reduce((s, r) => s + Math.max(0, r.balanceCents), 0),
    overdueCents: rows.reduce((s, r) => s + (r.state === "overdue" ? r.balanceCents : 0), 0),
  };
  return {
    id: st.id,
    kind: st.kind as StatementKind,
    fromOn: st.fromOn,
    toOn: st.toOn,
    asOf: today,
    createdAt: st.createdAt,
    link: statementLink(st.token),
    company,
    customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone, smsOptOut: customer.smsOptOut, billTo: customer.billTo, property: customer.properties[0] ?? null },
    rows,
    payments,
    totals,
  };
}
export type StatementView = Awaited<ReturnType<typeof build>>;

export async function getStatement(actor: Actor, id: string) {
  const st = await db.statement.findUnique({ where: { id } });
  if (!st || !canWorkIn(actor, st.companyId)) throw new NotFoundError("Statement not found");
  return build(st);
}

/** The customer's private link. Null for unknown links. Logs the first open. */
export async function statementByToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const st = await db.statement.findUnique({ where: { token } });
  return st ? build(st) : null;
}
