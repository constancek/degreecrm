// Degree estimate templates: save an estimate, start a new one for another lead from it.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteEstimateTemplate, listEstimateTemplates, renameEstimateTemplate, saveEstimateTemplate, startFromTemplate } from "@/lib/services/estimate-templates";
import { createLead } from "@/lib/services/leads";
import { createProposalDraft, getProposal, saveProposal, toEditInput } from "@/lib/services/proposals";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("keeps packages, add-on prices and the payment schedule; tax comes from the new address", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const tech = await makeUser("tech", "t@x.test");
  const a = await createLead(owner, { customer: { name: "Pat", phone: "5135550123" }, property: { street: "1 Vine St" }, title: "Furnace", trade: "hvac" });
  const opt = (tier: "good" | "better" | "best", priceCents: number) => ({ tier, title: `Furnace ${tier}`, priceCents, lineItems: [{ description: "Install furnace", qty: 1 }, { description: "Smart thermostat", qty: 1, isOptional: true }] });
  const draft = await createProposalDraft(owner, a.id, { summary: "New furnace", options: [opt("good", 400_000), opt("better", 550_000), opt("best", 700_000)] });
  const edit = toEditInput(draft);
  edit.options = edit.options.map((o) => ({ ...o, lineItems: o.lineItems.map((l) => (l.isOptional ? { ...l, unitCents: 35_000 } : l)) }));
  await saveProposal(owner, draft.id, { ...edit, depositPercent: 30, milestones: [{ label: "Install day", percent: 70 }] });

  await expect(saveEstimateTemplate(tech, draft.id, { name: "Furnace", category: "Heating" })).rejects.toThrow(/Only the office/);
  const t = await saveEstimateTemplate(owner, draft.id, { name: "Furnace replacement", category: "Heating" });
  await expect(saveEstimateTemplate(owner, draft.id, { name: "furnace REPLACEMENT", category: "" })).rejects.toThrow(/already a template/);
  expect((await listEstimateTemplates({ trade: "hvac" })).map((x) => x.name)).toEqual(["Furnace replacement"]);
  expect(await listEstimateTemplates({ trade: "plumbing" })).toHaveLength(0);

  // A tech on site can start from it.
  const b = await createLead(owner, { customer: { name: "Lee", phone: "5135550199" }, property: { street: "2 Elm St" }, title: "Old furnace", trade: "hvac" });
  await db.lead.update({ where: { id: b.id }, data: { assignedToId: tech.id } });
  const p = await startFromTemplate(tech, b.id, t.id);
  const full = await getProposal(owner, p.id);
  expect(full.leadId).toBe(b.id);
  expect(full.status).toBe("draft");
  expect(full.options.map((o) => o.priceCents)).toEqual([400_000, 550_000, 700_000]);
  expect(full.options[0]!.lineItems.find((l) => l.isOptional)).toMatchObject({ unitCents: 35_000, needsPrice: false });
  expect([full.depositPercent, full.milestones.map((m) => [m.label, m.percent])]).toEqual([30, [["Install day", 70]]]);
  expect(await db.activity.count({ where: { leadId: b.id, body: { contains: 'from the template "Furnace replacement"' } } })).toBe(1);

  await renameEstimateTemplate(owner, t.id, { name: "Furnace swap", category: "Heating" });
  await deleteEstimateTemplate(owner, t.id);
  expect(await listEstimateTemplates()).toHaveLength(0);
  await expect(startFromTemplate(owner, b.id, t.id)).rejects.toThrow(/not found/);
});
