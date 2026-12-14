// Lead sources from Settings: Degree's "Heard about us" on leads, Bulldog's deal Source; renames carry over.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createCustomer } from "@/lib/services/customers";
import { createDeal, type DealInput } from "@/lib/services/deals";
import { addUsualSources, listLeadSources, saveLeadSource, setLeadSourceActive, USUAL_SOURCES } from "@/lib/services/lead-sources";
import { createLead, updateLead } from "@/lib/services/leads";
import { salesReport } from "@/lib/services/reports";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const deal = (over: Partial<DealInput> = {}): DealInput => ({ title: "Kitchen", customerName: "Pat", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "", stage: "cold", valueCents: 0, notes: "", ...over });

it("Degree leads take a source from the list; renaming carries over; turning off keeps history; the report adds them up", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const google = await saveLeadSource(owner, "degree", null, "Google");
  await saveLeadSource(owner, "degree", null, "Yelp");
  await expect(saveLeadSource(owner, "degree", null, "google")).rejects.toThrow(/already a source called Google/);

  const c = await createCustomer(owner, { name: "Lee", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
  const lead = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac", heardFrom: "google" });
  expect(lead.heardFrom).toBe("Google");
  await expect(createLead(owner, { customerId: c.id, title: "x", trade: "hvac", heardFrom: "Billboard" })).rejects.toThrow(/isn't one of the lead sources/);

  await saveLeadSource(owner, "degree", google.id, "Google search");
  expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).heardFrom).toBe("Google search");

  await setLeadSourceActive(owner, "degree", google.id, false);
  expect((await listLeadSources(owner, "degree")).map((s) => s.name)).toEqual(["Yelp"]);
  expect(await listLeadSources(owner, "degree", { includeInactive: true, withUsage: true })).toMatchObject([
    { name: "Google search", active: false, used: 1 },
    { name: "Yelp", active: true, used: 0 },
  ]);
  // A turned-off source stays on the lead when other details are saved; it can be cleared.
  await updateLead(owner, lead.id, { title: "No heat upstairs", heardFrom: "Google search" });
  await expect(updateLead(owner, lead.id, { heardFrom: "Nope" })).rejects.toThrow(/isn't one/);

  const r = await salesReport(owner, { from: "2020-01-01", to: "2100-01-01" });
  expect(r.heard.map((h) => [h.label, h.leads])).toEqual([["Google search", 1]]);
  await updateLead(owner, lead.id, { heardFrom: "" });
  expect((await salesReport(owner, { from: "2020-01-01", to: "2100-01-01" })).heard).toEqual([]);
});

it("Bulldog: renaming fixes the company's deals only; the usual list is added once; only the owner edits", async () => {
  const owner = await makeUser("owner", "o@x.test");
  expect(await addUsualSources(owner, "bulldog")).toBe(USUAL_SOURCES.length);
  expect(await addUsualSources(owner, "bulldog")).toBe(0);
  const thumb = (await listLeadSources(owner, "bulldog")).find((s) => s.name === "Thumbtack")!;
  const d = await createDeal(owner, "bulldog", deal({ source: "thumbtack" }));
  await createDeal(owner, "bulldog", deal({ source: "Anything else" }));
  await saveLeadSource(owner, "bulldog", thumb.id, "Thumbtack Pro");
  expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).source).toBe("Thumbtack Pro");

  const office = await makeUser("office", "f@x.test", ["bulldog"]);
  await expect(saveLeadSource(office, "bulldog", null, "Mine")).rejects.toThrow(/owner/);
  expect((await listLeadSources(office, "bulldog")).length).toBe(USUAL_SOURCES.length);
  await expect(listLeadSources(office, "degree")).rejects.toThrow();
});
