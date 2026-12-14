// Degree recurring work: repeating due visits for a customer, booked into ordinary leads.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addAddress, createCustomer, updateCustomer, type CustomerInput } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { bookRecurringVisit, customerRecurringWork, recurringDue, setRecurringVisit, startRecurringWork, stopRecurringWork, tickRecurringWork } from "@/lib/services/recurring-work";
import { addMonths } from "@/lib/ymd";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const person = (over: Partial<CustomerInput> = {}): CustomerInput => ({ name: "Pat Doe", phone: "5135550142", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "", ...over });

async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const c = await createCustomer(owner, person());
  const p = await addAddress(owner, c.id, { street: "1 Main St", unit: "", city: "", state: "", zip: "", notes: "" });
  return { owner, c, p };
}

it("lists the visits, books one as a lead, closes it when the visit is done, and skips or stops", async () => {
  const { owner, c, p } = await setup();
  const today = easternYmd(new Date());
  const base = { title: "Filter change", trade: "hvac" as const, propertyId: p.id, rule: "every3months" as const, startsOn: today, endsOn: "", notes: "" };
  await expect(startRecurringWork(owner, c.id, { ...base, rule: "daily" })).rejects.toThrow(/every week at most/);
  await expect(startRecurringWork(owner, c.id, { ...base, endsOn: today })).rejects.toThrow(/after the first day/);
  const tech = await makeUser("tech", "t@x.test");
  await expect(startRecurringWork(tech, c.id, base)).rejects.toThrow(/access/);

  const w = await startRecurringWork(owner, c.id, base);
  const [mine] = await customerRecurringWork(owner, c.id);
  // Open-ended: 12 months ahead, every 3 months = 5 dates (today through today + 12 months).
  expect(mine!.visits.map((v) => v.dueOn)).toEqual([0, 3, 6, 9, 12].map((n) => addMonths(today, n)));

  const due = await recurringDue(owner);
  expect(due.map((v) => v.dueOn)).toContain(today);
  const leadId = await bookRecurringVisit(owner, due[0]!.id);
  expect(await bookRecurringVisit(owner, due[0]!.id)).toBe(leadId);
  expect(await db.lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ title: "Filter change", propertyId: p.id, trade: "hvac" });
  await db.visit.create({ data: { leadId, kind: "estimate", start: new Date(), end: new Date(), status: "done", completedAt: new Date() } });
  expect(await tickRecurringWork()).toBe(1);
  expect((await db.recurringVisit.findUniqueOrThrow({ where: { id: due[0]!.id } })).doneOn).toBe(today);

  const next = mine!.visits[1]!;
  await setRecurringVisit(owner, next.id, "skip");
  await expect(setRecurringVisit(owner, mine!.visits[0]!.id, "skip")).rejects.toThrow(/can't be skipped/);
  await stopRecurringWork(owner, w.id);
  // Stopping drops what isn't booked or done; the done one stays as history.
  expect((await customerRecurringWork(owner, c.id))[0]!.visits.map((v) => v.dueOn)).toEqual([today]);
  expect(await recurringDue(owner)).toHaveLength(0);
});

it("tops open-ended work up to 12 months ahead and respects an end date and do-not-service", async () => {
  const { owner, c, p } = await setup();
  const today = easternYmd(new Date());
  const w = await startRecurringWork(owner, c.id, { title: "Drain check", trade: "plumbing", propertyId: p.id, rule: "monthly", startsOn: addMonths(today, -6), endsOn: "", notes: "" });
  const count = () => db.recurringVisit.count({ where: { workId: w.id } });
  expect(await count()).toBe(19);
  // Pretend the newest dates were never listed: the scheduler adds them back once.
  await db.recurringVisit.deleteMany({ where: { workId: w.id, dueOn: { gt: addMonths(today, 6) } } });
  expect(await tickRecurringWork()).toBe(6);
  expect(await count()).toBe(19);
  expect(await tickRecurringWork()).toBe(0);

  const ending = await startRecurringWork(owner, c.id, { title: "Sump test", trade: "plumbing", propertyId: p.id, rule: "every6months", startsOn: today, endsOn: addMonths(today, 7), notes: "" });
  expect(await db.recurringVisit.count({ where: { workId: ending.id } })).toBe(2);

  await updateCustomer(owner, c.id, person({ doNotService: true }));
  await expect(startRecurringWork(owner, c.id, { title: "x", trade: "hvac", propertyId: p.id, rule: "yearly", startsOn: today, endsOn: "", notes: "" })).rejects.toThrow(/do not service/);
});
