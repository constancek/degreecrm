// Custom fields: the owner adds them per company; the office fills them in on customers, leads, deals and jobs.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createCustomer } from "@/lib/services/customers";
import { recordFields, saveCustomField, saveRecordFields, setCustomFieldActive, listCustomFields } from "@/lib/services/custom-fields";
import { createDeal } from "@/lib/services/deals";
import { createLead } from "@/lib/services/leads";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const customer = (owner: Awaited<ReturnType<typeof makeUser>>, name = "Lee") =>
  createCustomer(owner, { name, phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });

it("the owner adds fields; values are checked by type; blanks clear; techs can't edit; turned-off fields hide", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const tech = await makeUser("tech", "t@x.test");
  const gate = await saveCustomField(owner, "degree", null, { record: "customer", label: "Gate code", kind: "text" });
  const units = await saveCustomField(owner, "degree", null, { record: "customer", label: "Units", kind: "number" });
  const fuel = await saveCustomField(owner, "degree", null, { record: "customer", label: "Fuel", kind: "choice", optionsText: "Gas\nElectric\nGas" });
  expect(fuel.options).toEqual(["Gas", "Electric"]);
  await expect(saveCustomField(owner, "degree", null, { record: "customer", label: "Size", kind: "choice", optionsText: "Only" })).rejects.toThrow();
  await expect(saveCustomField(tech, "degree", null, { record: "customer", label: "X", kind: "text" })).rejects.toThrow();
  await expect(saveCustomField(owner, "degree", null, { record: "customer", label: "gate code", kind: "text" })).rejects.toThrow();

  const c = await customer(owner);
  await expect(saveRecordFields(owner, "customer", c.id, { [units.id]: "lots" })).rejects.toThrow(/should be a number/);
  await expect(saveRecordFields(owner, "customer", c.id, { [fuel.id]: "Oil" })).rejects.toThrow(/pick one/);
  await saveRecordFields(owner, "customer", c.id, { [gate.id]: " #1234 ", [units.id]: "1,200", [fuel.id]: "Gas" });
  expect((await recordFields(owner, "customer", c.id)).map((f) => [f.label, f.shown])).toEqual([
    ["Gate code", "#1234"],
    ["Units", "1200"],
    ["Fuel", "Gas"],
  ]);
  await expect(saveRecordFields(tech, "customer", c.id, { [gate.id]: "x" })).rejects.toThrow(/Only the office/);

  // A choice taken off the list stays on records that already have it.
  await saveCustomField(owner, "degree", fuel.id, { record: "customer", label: "Fuel", kind: "choice", optionsText: "Electric\nPropane" });
  await saveRecordFields(owner, "customer", c.id, { [fuel.id]: "Gas", [gate.id]: "" });
  const stored = (await db.customer.findUniqueOrThrow({ where: { id: c.id } })).customFields as Record<string, string>;
  expect(stored[fuel.id]).toBe("Gas");
  expect(stored[gate.id]).toBeUndefined();

  await setCustomFieldActive(owner, "degree", units.id, false);
  expect((await recordFields(owner, "customer", c.id)).map((f) => f.label)).not.toContain("Units");
  expect((await listCustomFields(owner, "degree", { includeInactive: true })).length).toBe(3);
});

it("Degree leads and Bulldog deals each get their own company's fields", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const when = await saveCustomField(owner, "degree", null, { record: "lead", label: "Best time", kind: "date" });
  const permit = await saveCustomField(owner, "bulldog", null, { record: "deal", label: "Permit needed", kind: "yesno" });
  const c = await customer(owner);
  const lead = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac" });
  await saveRecordFields(owner, "lead", lead.id, { [when.id]: "2026-12-20" });
  expect((await recordFields(owner, "lead", lead.id))[0]).toMatchObject({ label: "Best time", shown: "Dec 20, 2026" });
  await expect(saveRecordFields(owner, "lead", lead.id, { [permit.id]: "yes" })).rejects.toThrow(/isn't on this record/);

  const deal = await createDeal(owner, "bulldog", { title: "Kitchen", customerName: "Pat", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "", stage: "cold", valueCents: 0, notes: "" });
  await saveRecordFields(owner, "deal", deal.id, { [permit.id]: "yes" });
  expect((await recordFields(owner, "deal", deal.id)).map((f) => [f.label, f.shown])).toEqual([["Permit needed", "Yes"]]);
});
