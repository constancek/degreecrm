// In-app alerts: customer/system activity per company, what each person may see, and "seen up to".

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SYSTEM } from "@/lib/services/actor";
import { recordActivity } from "@/lib/services/activity";
import { alertCount, listAlerts, markAlertsSeen } from "@/lib/services/alerts";
import { createCustomer } from "@/lib/services/customers";
import { createDeal } from "@/lib/services/deals";
import { createLead } from "@/lib/services/leads";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("shows customer and system events for the companies a person works in, not staff actions; seen moves forward only", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const bulldogOffice = await makeUser("office", "b@x.test", ["bulldog"]);
  const tech = await makeUser("tech", "t@x.test");
  const c = await createCustomer(owner, { name: "Lee Ray", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
  const lead = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac" });
  const deal = await createDeal(owner, "bulldog", { title: "Kitchen", customerName: "Pat Doe", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "", stage: "cold", valueCents: 0, notes: "" });

  const t0 = new Date();
  await recordActivity(db, SYSTEM("Customer"), { type: "proposal_signed", leadId: lead.id, body: "Signed Premium" });
  await recordActivity(db, SYSTEM("Customer"), { type: "quote_viewed", dealId: deal.id });
  await recordActivity(db, owner, { type: "proposal_signed", leadId: lead.id }); // staff did it: not an alert
  await recordActivity(db, SYSTEM("Customer"), { type: "note", leadId: lead.id }); // not an alert type

  expect(await alertCount(owner)).toBe(2);
  expect(await alertCount(bulldogOffice)).toBe(1);
  expect(await alertCount(tech)).toBe(0);

  const { items } = await listAlerts(owner);
  expect(items.map((a) => [a.what, a.who, a.company, a.href?.split("/")[1], a.isNew])).toEqual([
    ["Proposal opened", "Pat Doe", "Bulldog", "sales", true],
    ["Estimate signed", "Lee Ray", "Degree", "leads", true],
  ]);
  expect((await listAlerts(bulldogOffice)).items.map((a) => a.what)).toEqual(["Proposal opened"]);

  await markAlertsSeen(owner, items[0]!.at);
  expect(await alertCount(owner)).toBe(0);
  await markAlertsSeen(owner, t0); // older: no change
  expect(await alertCount(owner)).toBe(0);
  await recordActivity(db, SYSTEM("Customer"), { type: "change_requested", leadId: lead.id });
  expect(await alertCount(owner)).toBe(1);
  expect((await listAlerts(owner)).items.filter((a) => a.isNew).map((a) => a.what)).toEqual(["Changes requested on an estimate"]);
});
