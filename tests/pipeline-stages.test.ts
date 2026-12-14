// The owner's own pipeline columns on the Degree lead board and Bulldog's sales board.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { changeStage, createLead, moveLeadToCustomStage } from "@/lib/services/leads";
import { createDeal, moveDeal, moveDealToCustomStage } from "@/lib/services/deals";
import { boardOrder, customColumns, deletePipelineStage, leadBoardColumns, movePipelineStage, savePipelineStage } from "@/lib/services/pipeline-stages";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("the owner adds, reorders and removes columns; a card keeps its stage while in one", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const office = await makeUser("office", "f@x.test", ["degree", "bulldog"]);
  await expect(savePipelineStage(office, "degree", "lead", null, { name: "X", after: "new" })).rejects.toThrow(/Only the owner/);
  await expect(savePipelineStage(owner, "degree", "deal", null, { name: "X", after: "cold" })).rejects.toThrow(/other company/);
  await expect(savePipelineStage(owner, "degree", "lead", null, { name: "X", after: "cold" })).rejects.toThrow(/Pick where/);
  await expect(savePipelineStage(owner, "degree", "lead", null, { name: "Paid", after: "new" })).rejects.toThrow(/built-in column/);

  const fin = await savePipelineStage(owner, "degree", "lead", null, { name: "Waiting on financing", after: "estimate_sent" });
  const parts = await savePipelineStage(owner, "degree", "lead", null, { name: "Parts ordered", after: "estimate_sent" });
  await expect(savePipelineStage(owner, "degree", "lead", null, { name: "waiting on FINANCING", after: "new" })).rejects.toThrow(/already a column/);
  expect((await leadBoardColumns()).map((c) => c.name)).toEqual(["Waiting on financing", "Parts ordered"]);
  await movePipelineStage(owner, "degree", "lead", parts.id, "up");
  expect((await leadBoardColumns()).map((c) => c.name)).toEqual(["Parts ordered", "Waiting on financing"]);
  expect(boardOrder(["estimate_sent", "estimate_approved"], await leadBoardColumns())).toEqual(["estimate_sent", `c:${parts.id}`, `c:${fin.id}`, "estimate_approved"]);

  // A lead moves in: its stage stays; a stage change takes it out; dragging back to its own stage clears it.
  const lead = await createLead(owner, { customer: { name: "Pat", phone: "5135550123" }, title: "No heat", trade: "hvac" });
  await moveLeadToCustomStage(office, lead.id, fin.id);
  let row = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect([row.stage, row.customStageId]).toEqual(["new", fin.id]);
  await changeStage(owner, lead.id, "new");
  row = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect([row.stage, row.customStageId]).toEqual(["new", null]);
  await moveLeadToCustomStage(office, lead.id, fin.id);
  await changeStage(owner, lead.id, "follow_up");
  row = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect([row.stage, row.customStageId]).toEqual(["follow_up", null]);

  // Removing a column puts its cards back.
  await moveLeadToCustomStage(office, lead.id, fin.id);
  await deletePipelineStage(owner, "degree", "lead", fin.id);
  row = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect([row.stage, row.customStageId]).toEqual(["follow_up", null]);
  await expect(moveLeadToCustomStage(office, lead.id, fin.id)).rejects.toThrow(/gone/);

  // Bulldog deals.
  const hold = await savePipelineStage(owner, "bulldog", "deal", null, { name: "Design meeting", after: "warm" });
  await expect(moveLeadToCustomStage(office, lead.id, hold.id)).rejects.toThrow(/gone/);
  const deal = await createDeal(owner, "bulldog", { title: "Kitchen", customerName: "Pat Doe", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "", stage: "warm", valueCents: 0, notes: "" });
  await moveDealToCustomStage(office, deal.id, hold.id);
  expect(await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).toMatchObject({ stage: "warm", customStageId: hold.id });
  await moveDeal(office, deal.id, "warm");
  expect(await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).toMatchObject({ stage: "warm", customStageId: null });
  await moveDealToCustomStage(office, deal.id, hold.id);
  await moveDeal(office, deal.id, "estimate_requested");
  expect(await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).toMatchObject({ stage: "estimate_requested", customStageId: null });
  expect((await customColumns("bulldog", "deal")).map((c) => c.name)).toEqual(["Design meeting"]);
});
