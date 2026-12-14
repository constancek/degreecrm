// Saved checklists used as job templates (Bulldog New job).

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRemodelJob, type RemodelJobInput } from "@/lib/services/remodel-jobs";
import { listTasks, saveChecklistTemplate } from "@/lib/services/work";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const input = (over: Partial<RemodelJobInput> = {}): RemodelJobInput => ({ title: "Elm bath", customerName: "", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "scheduled", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "", ...over });

it("a template adds its checklist and labels to the new job and notes it in the history", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const permit = await db.jobLabel.create({ data: { companyId: "bulldog", name: "Permit" } });
  const t = await saveChecklistTemplate(owner, "bulldog", { name: "Bathroom", text: "Demo\nTile", jobTitle: "Bathroom remodel", jobNotes: "Check subfloor", materialsBudgetCents: 450_000, labelIds: [permit.id] });
  expect(t).toMatchObject({ jobTitle: "Bathroom remodel", materialsBudgetCents: 450_000 });

  const job = await createRemodelJob(owner, "bulldog", input(), { templateId: t.id });
  expect((await listTasks(owner, job.id)).map((x) => x.title)).toEqual(["Demo", "Tile"]);
  const full = await db.job.findUniqueOrThrow({ where: { id: job.id }, include: { labels: true, activities: true } });
  expect(full.labels.map((l) => l.name)).toEqual(["Permit"]);
  expect(full.activities.map((a) => a.body)).toContain(`Job ${job.number} created from Bathroom`);

  // Editing the template later doesn't touch the job; labels are replaced, not added.
  await saveChecklistTemplate(owner, "bulldog", { id: t.id, name: "Bathroom", text: "Demo", labelIds: [] });
  expect((await db.checklistTemplate.findUniqueOrThrow({ where: { id: t.id }, include: { labels: true } })).labels).toEqual([]);
  expect(await listTasks(owner, job.id)).toHaveLength(2);
});

it("a template with only job details is allowed; empty ones, other companies' labels and templates are not", async () => {
  const owner = await makeUser("owner", "o@x.test");
  await expect(saveChecklistTemplate(owner, "bulldog", { name: "Nothing", text: "" })).rejects.toThrow(/at least one item/);
  const t = await saveChecklistTemplate(owner, "bulldog", { name: "Deck", text: "", jobTitle: "Deck" });
  const job = await createRemodelJob(owner, "bulldog", input(), { templateId: t.id });
  expect(await listTasks(owner, job.id)).toEqual([]);

  const degreeLabel = await db.jobLabel.create({ data: { companyId: "degree", name: "VIP" } });
  await expect(saveChecklistTemplate(owner, "bulldog", { name: "X", text: "a", labelIds: [degreeLabel.id] })).rejects.toThrow(/this company/);
  await expect(saveChecklistTemplate(owner, "bulldog", { name: "X", text: "a", materialsBudgetCents: -1 })).rejects.toThrow(/negative/);
  await expect(createRemodelJob(owner, "bulldog", input(), { templateId: "nope" })).rejects.toThrow(/isn't there/);
});
