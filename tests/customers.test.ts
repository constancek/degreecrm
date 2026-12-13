// Customer records, equipment, service plans.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addAddress, addContact, createCustomer, customerHistory, deleteCustomer, getCustomer, listCustomers, listEquipment, saveEquipment, updateCustomer, type CustomerInput, type EquipmentInput } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { createLead } from "@/lib/services/leads";
import { bookPlanVisit, cancelPlan, closePlanVisits, customerPlans, plansDue, recordPlanPayment, renewPlan, savePlanTemplate, startPlan, termSchedule, undoPlanPayment } from "@/lib/services/plans";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import type { StaffActor } from "@/lib/session";
import { addMonths } from "@/lib/ymd";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const person = (over: Partial<CustomerInput> = {}): CustomerInput => ({ name: "Pat Doe", phone: "5135550142", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "", ...over });
const furnace = (over: Partial<EquipmentInput> = {}): EquipmentInput => ({ kind: "Furnace", make: "Acme", model: "F1", serial: "S1", location: "Basement", installedOn: "2020-01-05", lastServicedOn: "", warrantyUntil: "", notes: "", removed: false, ...over });
const job = { title: "Kitchen", customerName: "", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" };
async function withAddress(actor: StaffActor, over: Partial<CustomerInput> = {}) {
  const c = await createCustomer(actor, person(over));
  const p = await addAddress(actor, c.id, { street: "1 Main St", unit: "", city: "", state: "", zip: "", notes: "" });
  return { c, p };
}

it("adds months without running past the end of a month", () => {
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
  expect(addMonths("2026-12-12", 12)).toBe("2027-12-12");
  expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
});

describe("customers", () => {
  it("keeps clean tags and refuses a phone number someone else has", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const c = await createCustomer(owner, person({ tags: " VIP, vip ,Landlord,," }));
    expect(c.tags).toEqual(["vip", "Landlord"]);
    await expect(createCustomer(owner, person({ name: "Other" }))).rejects.toThrow("already belongs to Pat Doe");
    await expect(createCustomer(owner, person({ phone: "12" }))).rejects.toThrow("US number");
    await expect(addContact(owner, c.id, { name: "Kim", label: "Tenant", phone: "", email: "" })).rejects.toThrow("Add a phone number or an email");
    await addContact(owner, c.id, { name: "Kim", label: "Tenant", phone: "5135550188", email: "" });
    const find = (q: string) => listCustomers(owner, { companyKind: "service", companyId: "degree", q }).then((r) => r.length);
    expect([await find("kim"), await find("555-0188"), await find("pat"), await find("nobody")]).toEqual([1, 1, 1, 0]);
  });

  it("shows each company's people only their own customers and work", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const bulldog = await makeUser("office", "b@x.test", ["bulldog"]);
    const degree = await makeUser("office", "d@x.test", ["degree"]);
    const a = await createCustomer(owner, person());
    const b = await createCustomer(owner, person({ name: "Lee", phone: "5135550143" }));
    await createLead(owner, { customerId: a.id, title: "No heat", trade: "hvac" });
    await createRemodelJob(owner, "bulldog", job, { customerId: b.id });
    await expect(getCustomer(bulldog, a.id)).rejects.toThrow("not found");
    await expect(getCustomer(degree, b.id)).rejects.toThrow("not found");
    expect((await listCustomers(bulldog, { companyKind: "remodel", companyId: "bulldog" })).map((c) => c.name)).toEqual(["Lee"]);
    // A shared customer: Bulldog staff see the remodel job, not Degree's lead.
    await createRemodelJob(owner, "bulldog", job, { customerId: a.id });
    const seen = await customerHistory(bulldog, a.id);
    expect([seen.leads.length, seen.jobs.length]).toEqual([0, 1]);
    const tech = await makeUser("tech", "t@x.test");
    await expect(getCustomer(tech, a.id)).rejects.toThrow("Office only");
  });

  it("blocks new work for do-not-service customers and deleting anyone with history", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const c = await createCustomer(owner, person());
    await updateCustomer(owner, c.id, person({ doNotService: true, doNotServiceReason: "unpaid" }));
    await expect(createLead(owner, { customerId: c.id, title: "x", trade: "hvac" })).rejects.toThrow("do not service (unpaid)");
    await expect(createRemodelJob(owner, "bulldog", job, { customerId: c.id })).rejects.toThrow("do not service");
    await updateCustomer(owner, c.id, person());
    await createLead(owner, { customerId: c.id, title: "x", trade: "hvac" });
    await expect(deleteCustomer(owner, c.id)).rejects.toThrow("has history");
    const empty = await createCustomer(owner, person({ phone: "" }));
    await deleteCustomer(owner, empty.id);
    expect(await db.customer.count()).toBe(1);
  });

  it("lets a tech record equipment only where they have a visit", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const tech = await makeUser("tech", "t@x.test");
    const { c, p } = await withAddress(owner);
    await expect(saveEquipment(tech, { propertyId: p.id }, furnace())).rejects.toThrow("not found");
    const lead = await createLead(owner, { customerId: c.id, propertyId: p.id, title: "No heat", trade: "hvac" });
    await db.visit.create({ data: { leadId: lead.id, kind: "estimate", techId: tech.id, start: new Date(), end: new Date() } });
    await saveEquipment(tech, { propertyId: p.id }, furnace());
    const [e] = await listEquipment(tech, p.id);
    await saveEquipment(owner, { propertyId: p.id, id: e!.id }, furnace({ removed: true }));
    expect((await listEquipment(owner, p.id))[0]).toMatchObject({ removed: true, installedOn: "2020-01-05" });
    await expect(saveEquipment(owner, { propertyId: p.id }, furnace({ installedOn: "2020-13-05" }))).rejects.toThrow("Check the date");
  });
});

describe("service plans", () => {
  const club = { name: "Comfort Club", description: "", trade: "hvac" as const, priceCents: 1_999, billing: "monthly" as const, visitsPerYear: 2, active: true };
  async function setup(startsOn = easternYmd(new Date())) {
    const owner = await makeUser("owner", "o@x.test");
    const { c, p } = await withAddress(owner);
    const t = await savePlanTemplate(owner, undefined, club);
    const plan = await startPlan(owner, c.id, { templateId: t.id, propertyId: p.id, startsOn, notes: "" });
    return { owner, c, p, t, plan };
  }

  it("spreads visits and bills over the year", () => {
    const s = termSchedule("2026-01-31", club);
    expect(s.visits).toEqual(["2026-01-31", "2026-07-31"]);
    expect(s.bills).toHaveLength(12);
    expect(s.bills[1]).toEqual({ dueOn: "2026-02-28", amountCents: 1_999 });
    expect(termSchedule("2026-01-31", { ...club, billing: "yearly", visitsPerYear: 0 })).toMatchObject({ visits: [], bills: [{ dueOn: "2026-01-31" }], renewsOn: "2027-01-31" });
  });

  it("books a visit as a lead, and closes it when the visit is done", async () => {
    const { owner, c, plan } = await setup();
    const due = await plansDue(owner);
    expect([due.visits.length, due.bills.length, due.renewals.length, due.yearlyCents]).toEqual([1, 1, 0, 23_988]);
    const leadId = await bookPlanVisit(owner, due.visits[0]!.id);
    expect(await bookPlanVisit(owner, due.visits[0]!.id)).toBe(leadId);
    expect(await closePlanVisits()).toBe(0);
    await db.visit.create({ data: { leadId, kind: "estimate", start: new Date(), end: new Date(), status: "done", completedAt: new Date() } });
    expect(await closePlanVisits()).toBe(1);
    expect((await customerPlans(owner, c.id))[0]!.visits[0]!.doneOn).toBe(easternYmd(new Date()));
    expect(plan.name).toBe("Comfort Club");
  });

  it("takes each payment once", async () => {
    const { owner } = await setup();
    const bill = (await plansDue(owner)).bills[0]!;
    const pay = { paidOn: easternYmd(new Date()), method: "check", reference: "" };
    const both = await Promise.allSettled([recordPlanPayment(owner, bill.id, pay), recordPlanPayment(owner, bill.id, pay)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const office = await makeUser("office", "d@x.test", ["degree"]);
    await expect(undoPlanPayment(office, bill.id)).rejects.toThrow("Only the owner");
    await undoPlanPayment(owner, bill.id);
    expect((await plansDue(owner)).bills).toHaveLength(1);
  });

  it("renews once, at the new price, only near the end", async () => {
    const fresh = await setup();
    await expect(renewPlan(fresh.owner, fresh.plan.id)).rejects.toThrow("already good until");
    await expect(startPlan(fresh.owner, fresh.c.id, { templateId: fresh.t.id, propertyId: fresh.p.id, startsOn: "2026-01-01", notes: "" })).rejects.toThrow("already have this plan");
    await db.customerPlan.update({ where: { id: fresh.plan.id }, data: { renewsOn: addMonths(easternYmd(new Date()), 1) } });
    await savePlanTemplate(fresh.owner, fresh.t.id, { ...club, priceCents: 2_500 });
    const both = await Promise.allSettled([renewPlan(fresh.owner, fresh.plan.id), renewPlan(fresh.owner, fresh.plan.id)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [plan] = await customerPlans(fresh.owner, fresh.c.id);
    expect(plan).toMatchObject({ priceCents: 2_500, renewsOn: addMonths(addMonths(easternYmd(new Date()), 1), 12) });
    expect(plan!.bills).toHaveLength(24);
  });

  it("cancels without losing what's owed, and is closed to Bulldog staff", async () => {
    const { owner, c, plan } = await setup();
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(plansDue(office)).rejects.toThrow("access");
    await expect(cancelPlan(office, plan.id)).rejects.toThrow("access");
    expect(await customerPlans(office, c.id)).toEqual([]);
    await cancelPlan(owner, plan.id);
    const due = await plansDue(owner);
    expect([due.visits.length, due.bills.length, due.activeCount]).toEqual([0, 1, 0]);
    await expect(cancelPlan(owner, plan.id)).rejects.toThrow("already cancelled");
  });
});
