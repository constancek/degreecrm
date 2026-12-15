import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { metricsSpan, parseReport, spanBefore, type ReportKey } from "@/lib/metrics";
import { easternYmd } from "@/lib/services/dispatch";
import { reportExport, runReport, salesMetrics } from "@/lib/services/metrics";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const C = "bulldog";
const today = easternYmd(new Date());
const span = { from: "2026-05-01", to: "2026-05-31" };
const may = (d: number) => new Date(`2026-05-${String(d).padStart(2, "0")}T16:00:00Z`);

describe("dates", () => {
  it("periods, weeks from Sunday, and the period before", () => {
    const t = "2026-05-13"; // a Wednesday
    expect(metricsSpan({}, t)).toMatchObject({ from: "2026-04-14", to: t });
    expect(metricsSpan({ period: "week" }, t)).toMatchObject({ from: "2026-05-10", to: t });
    expect(metricsSpan({ period: "last_week" }, t)).toMatchObject({ from: "2026-05-03", to: "2026-05-09" });
    expect(metricsSpan({ period: "last_month" }, t)).toMatchObject({ from: "2026-04-01", to: "2026-04-30" });
    expect(metricsSpan({ from: "2026-02-01", to: "2026-01-01" }, t).period).toBe("");
    expect(spanBefore(span)).toEqual({ from: "2026-03-31", to: "2026-04-30" });
    expect(spanBefore(metricsSpan({ period: "all" }, t))).toBeNull();
  });
});

/**
 * May: Ann (Website, booked, ZIP 45202) approves a $1,000 kitchen with a $100 discount and later a $200 change order;
 * Bob (Referral, not booked) was sent $500 and hasn't answered; Cal has a $300 invoice and never had a proposal.
 */
async function may2026() {
  const owner = await makeUser("owner", "o@x.test");
  const sue = await makeUser("office", "sue@x.test", [C]);
  const crew = await db.crew.create({ data: { companyId: C, name: "North crew", color: "blue" } });
  const contact = async (name: string, source: string, zip: string, booked: boolean) => {
    const customer = await db.customer.create({ data: { name, leadSource: source, createdAt: may(2), email: `${name.toLowerCase()}@x.test` } });
    const property = await db.property.create({ data: { customerId: customer.id, street: "1 Test St", city: "Cincinnati", state: "OH", zip } });
    const job = await db.job.create({ data: { companyId: C, customerId: customer.id, propertyId: property.id, title: `${name} job`, status: "scheduled", totalCents: 0, depositCents: 0, crewId: name === "Ann" ? crew.id : null } });
    await db.deal.create({ data: { companyId: C, customerId: customer.id, title: `${name} deal`, source, ownerId: sue.id, jobId: job.id, createdAt: may(2), appointmentAt: booked ? may(5) : null } });
    return { customer, job };
  };
  const ann = await contact("Ann", "Website", "45202-1234", true);
  const bob = await contact("Bob", "Referral", "45039", false);
  const cal = await contact("Cal", "Website", "45202", false);
  const line = (name: string, cents: number, kind = "service") => ({ name, unitCents: cents, kind, taxable: false, sortOrder: 0 });
  const won = await db.quote.create({
    data: {
      companyId: C, jobId: ann.job.id, number: "P-1", token: "t".repeat(24), status: "accepted", sentAt: may(6), acceptedAt: may(10), acceptedTotalCents: 90_000, discountCents: 10_000, signatureMethod: "typed",
      items: { create: [line("Cabinets", 70_000, "product"), line("Install", 30_000), { ...line("Island", 99_000), optional: true }] },
    },
  });
  await db.changeOrder.create({ data: { companyId: C, quoteId: won.id, jobId: ann.job.id, number: "CO-1", token: "c".repeat(24), status: "accepted", acceptedAt: may(20), acceptedTotalCents: 20_000, items: { create: { name: "Outlet", unitCents: 20_000 } } } });
  // The deposit invoice of an approved proposal is not a second sale.
  await db.invoice.create({ data: { companyId: C, jobId: ann.job.id, quoteId: won.id, number: "I-1", token: "i".repeat(24), status: "sent", issuedOn: "2026-05-11", dueOn: "2026-05-20", items: { create: { description: "Deposit", unitCents: 45_000, sortOrder: 0 } } } });
  await db.quote.create({ data: { companyId: C, jobId: bob.job.id, number: "P-2", token: "u".repeat(24), status: "sent", sentAt: may(7), items: { create: line("Cabinets", 50_000) } } });
  await db.quote.create({ data: { companyId: C, jobId: bob.job.id, number: "P-3", token: "v".repeat(24), status: "draft", items: { create: line("Cabinets", 50_000) } } });
  await db.invoice.create({ data: { companyId: C, jobId: cal.job.id, number: "I-2", token: "j".repeat(24), status: "sent", issuedOn: "2026-05-12", dueOn: "2026-05-20", items: { create: { description: "Repair\nDetails", unitCents: 30_000, sortOrder: 0 } } } });
  // Degree's customer, never Bulldog's.
  await db.customer.create({ data: { name: "Dee", createdAt: may(3), leadSource: "Website" } });
  return { owner, sue };
}

const report = (actor: Parameters<typeof runReport>[0], key: ReportKey, sp: Record<string, string> = {}) => runReport(actor, C, key, parseReport(key, { from: span.from, to: span.to, ...sp }, today));

describe("metrics", () => {
  it("overview and cards", async () => {
    const { owner } = await may2026();
    const m = await salesMetrics(owner, C, span);
    expect(m.sums).toEqual({ salesCents: 140_000, won: 2, averageCents: 70_000, leads: 3, setRate: 33, closeRate: 50, proposals: 2 });
    expect(m.appointments).toEqual({ total: 1, kinds: [{ label: "Homeowner", value: 1 }] });
    const card = (id: string) => m.cards.find((c) => c.id === id)!.rows.map((r) => [r.label, r.value, r.share]);
    expect(card("leads-source")).toEqual([["Website", 2, 67], ["Referral", 1, 33]]);
    expect(card("leads-appointments")).toEqual([["Website", 1, 50], ["Referral", 0, 0]]);
    expect(card("sales-source")).toEqual([["Website", 140_000, 100]]);
    expect(card("closing-source")).toEqual([["Website", 1, 100], ["Referral", 0, 0]]);
    expect(card("sales-person")).toEqual([["sue", 140_000, 100]]);
    expect(card("sales-zip")).toEqual([["45202", 140_000, 100]]);
    expect(card("sales-crew")).toEqual([["North crew", 110_000, 79], ["No crew", 30_000, 21]]);
    // The option nobody picked isn't sold; the discount is its own row, so the rows add up to the sales.
    expect(card("sales-product")).toEqual([["Cabinets", 70_000, 50], ["Install", 30_000, 21], ["Repair", 30_000, 21], ["Outlet", 20_000, 14], ["Discounts and tax", -10_000, null]]);
    expect(m.insights.join(" ")).toContain("Sales are up $1,400 from the period before ($0)");
    expect((await salesMetrics(owner, C, { from: "2026-06-01", to: "2026-06-30" })).sums).toMatchObject({ salesCents: 0, won: 0, averageCents: 0, setRate: 0, closeRate: 0 });
  });

  it("reports: rows, filters, totals and the spreadsheet", async () => {
    const { owner } = await may2026();
    const leads = await report(owner, "leads");
    expect(leads.rows.map((r) => r.cells.contact).sort()).toEqual(["Ann", "Bob", "Cal"]);
    expect((await report(owner, "leads", { appt: "Yes" })).rows.map((r) => r.cells.status)).toEqual(["Scheduled"]);
    const closed = await report(owner, "closed");
    expect(closed).toMatchObject({ totalCents: 90_000 });
    expect(closed.rows[0]!.cells).toMatchObject({ contact: "Ann", zip: "45202", date: "2026-05-10", deal: "Ann deal" });
    expect((await report(owner, "sales", { record: "Invoice" })).totalCents).toBe(30_000);
    expect((await report(owner, "sales", { crew: "North crew", acceptance: "Approved by customer" })).totalCents).toBe(110_000);
    const prod = await report(owner, "production", { product: "Cabinets" });
    expect(prod.rows.map((r) => [r.cells.type, r.cells.value])).toEqual([["Product", 70_000]]);
    const sent = await report(owner, "proposals");
    expect(sent.rows.map((r) => r.cells.number)).toEqual(["P-2", "P-1"]);
    expect(sent.options.amount).toEqual(["Under $1,000"]);
    expect((await report(owner, "proposals", { status: "Approved" })).rows).toHaveLength(1);
    expect((await reportExport(owner, C, "closed", parseReport("closed", {}, today)))[1]).toContain("900.00");
    expect((await runReport(owner, C, "closed", parseReport("closed", { range: "any", from: "2020-01-01", to: "2020-02-01" }, today))).rows).toHaveLength(1);
  });

  it("owner and Bulldog only", async () => {
    const { owner, sue } = await may2026();
    await expect(salesMetrics(sue, C, span)).rejects.toThrow(/owner/);
    await expect(report(sue, "sales")).rejects.toThrow(/owner/);
    await expect(salesMetrics(owner, "degree", span)).rejects.toThrow(/Bulldog/);
  });
});
