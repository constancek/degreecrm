import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createDeal, moveDeal, moveDealToCustomStage, moveDealToPipeline } from "@/lib/services/deals";
import { changeStage } from "@/lib/services/leads";
import { savePipeline, setPipelineArchived, listPipelines } from "@/lib/services/pipelines";
import { deleteAutomation, listAutomations, onCardMoved, runDueAutomations, saveAutomation, setAutomationActive } from "@/lib/services/automations";
import { saveJobLabel } from "@/lib/services/job-extras";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(async () => {
  setQuoClient(null);
  setEmailClient(null);
  // The e2e run shares this database and expects Bulldog without a texting number.
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "" } });
});
afterAll(() => db.$disconnect());

// A Tuesday, 11 am Eastern: inside texting hours, and after any run created "now".
const TUESDAY = new Date("2030-01-08T16:00:00Z");
// A Sunday, 11 am Eastern: no texts on Sundays.
const SUNDAY = new Date("2030-01-06T16:00:00Z");

/** Plays the "card_moved" outbox events at a fixed time (instead of the real clock), like the outbox would. */
async function fire(now = TUESDAY) {
  const events = await db.outboxEvent.findMany({ where: { channel: "card_moved", status: "pending" }, orderBy: { createdAt: "asc" } });
  for (const e of events) {
    await db.outboxEvent.update({ where: { id: e.id }, data: { status: "sent" } });
    await onCardMoved(e.payload as never, now);
  }
  return events.length;
}

const dealInput = (extra: object = {}) => ({
  title: "Roof repair", customerName: "Dana Sample", customerPhone: "(513) 555-0141", customerEmail: "dana@example.test", street: "4 Test Ave", city: "Mason", state: "OH", zip: "45040",
  source: "Website", stage: "cold" as const, valueCents: 900_000, notes: "", ...extra,
});

describe("Bulldog pipelines", () => {
  it("the owner makes a pipeline; deals in it count as the built-in stages; archiving needs it empty", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    await expect(savePipeline(office, "bulldog", null, { name: "Roofing", stages: [{ name: "Inspect", countsAs: "cold" }] })).rejects.toThrow(/owner/);
    await expect(savePipeline(owner, "degree", null, { name: "Roofing", stages: [{ name: "Inspect", countsAs: "cold" }] })).rejects.toThrow();
    await expect(savePipeline(owner, "bulldog", null, { name: "Sales pipeline", stages: [{ name: "A", countsAs: "cold" }] })).rejects.toThrow(/built-in/);
    await expect(savePipeline(owner, "bulldog", null, { name: "X", stages: [{ name: "A", countsAs: "cold" }, { name: "a", countsAs: "warm" }] })).rejects.toThrow(/same name/);

    const id = await savePipeline(owner, "bulldog", null, {
      name: "Roofing",
      stages: [{ name: "Inspection", countsAs: "cold" }, { name: "Quote out", countsAs: "proposal_sent" }],
    });
    const [p] = await listPipelines(owner, "bulldog");
    expect(p).toMatchObject({ name: "Roofing", stages: [{ name: "Inspection", after: "cold" }, { name: "Quote out", after: "proposal_sent" }] });
    const [inspect, quote] = p!.stages;

    const deal = await createDeal(office, "bulldog", dealInput(), { pipelineId: id, pipelineStageId: quote!.id });
    expect(deal).toMatchObject({ pipelineId: id, customStageId: quote!.id, stage: "proposal_sent" });
    await moveDealToCustomStage(office, deal.id, inspect!.id);
    expect(await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).toMatchObject({ customStageId: inspect!.id, stage: "cold" });

    await expect(setPipelineArchived(owner, "bulldog", id, true)).rejects.toThrow(/1 open deal/);
    await moveDealToPipeline(office, deal.id, null);
    expect(await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).toMatchObject({ pipelineId: null, customStageId: null, stage: "cold" });
    await setPipelineArchived(owner, "bulldog", id, true);
    expect(await listPipelines(owner, "bulldog")).toEqual([]);
  });

  it("removing a stage switches off the automations watching it", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const id = await savePipeline(owner, "bulldog", null, { name: "Roofing", stages: [{ name: "Inspection", countsAs: "cold" }, { name: "Quote out", countsAs: "proposal_sent" }] });
    const [p] = await listPipelines(owner, "bulldog");
    const quote = p!.stages[1]!;
    const { automation } = await saveAutomation(owner, "bulldog", null, {
      name: "Quote follow-up", board: "pipeline", pipelineId: id, stageKey: `c:${quote.id}`,
      actions: [{ type: "alert_team", message: "Quote went out" }],
    });
    await savePipeline(owner, "bulldog", id, { name: "Roofing", stages: [{ id: p!.stages[0]!.id, name: "Inspection", countsAs: "cold" }] });
    expect(await db.automation.findUniqueOrThrow({ where: { id: automation.id } })).toMatchObject({ active: false });
  });
});

describe("automations", () => {
  it("a Bulldog deal entering a stage texts, tags, alerts and makes a task; a waiting action is skipped once the card leaves", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    const quo = createMockQuoClient();
    setQuoClient(quo);
    const label = await saveJobLabel(owner, "bulldog", null, { name: "Hot", color: "red" }).then(() => db.jobLabel.findFirstOrThrow({ where: { companyId: "bulldog" } }));

    // No texting number yet: saved, with a warning.
    await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "" } });
    const first = await saveAutomation(owner, "bulldog", null, {
      name: "Proposal sent", board: "deal", stageKey: "proposal_sent",
      actions: [
        { type: "text_customer", message: "Hi {first_name}, your {title} proposal from {company} is in your inbox." },
        { type: "add_label", labelId: label.id },
        { type: "alert_team", message: "{customer_name} has a proposal", emailUserIds: [office.id] },
        { type: "create_task", title: "Call {first_name} about the proposal", assignedToId: office.id, dueInDays: 2 },
        { type: "create_task", title: "Second follow-up", delayMinutes: 60 * 24 * 3 },
      ],
    });
    expect(first.warnings.join(" ")).toMatch(/no texting number/);
    expect(first.automation.createdVia).toBe("web");
    await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100" } });

    const deal = await createDeal(office, "bulldog", dealInput());
    expect(await fire()).toBe(0); // nothing watches Cold

    await moveDeal(office, deal.id, "proposal_sent");
    expect(await fire()).toBe(1);
    expect(quo.sent).toEqual([{ to: "+15135550141", content: "Hi Dana, your Roof repair proposal from Bulldog Remodel Group is in your inbox. Reply STOP to opt out." }]);
    expect(await db.deal.findUniqueOrThrow({ where: { id: deal.id }, include: { labels: true } }).then((d) => d.labels.map((l) => l.name))).toEqual(["Hot"]);
    expect(await db.activity.count({ where: { dealId: deal.id, type: "automation_alert" } })).toBe(1);
    const tasks = await db.task.findMany({ where: { dealId: deal.id } });
    expect(tasks).toMatchObject([{ title: "Call Dana about the proposal", assignedToId: office.id }]);
    expect(tasks[0]!.dueOn).toBeTruthy();

    // Three days later the deal has moved on: the second follow-up doesn't happen.
    const waiting = await db.automationRun.findFirstOrThrow({ where: { status: "pending" } });
    expect(waiting.actionIndex).toBe(4);
    await moveDeal(office, deal.id, "rejected");
    await runDueAutomations(new Date(TUESDAY.getTime() + 4 * 86_400_000));
    expect(await db.automationRun.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ status: "skipped", note: expect.stringMatching(/left the stage/) });
    expect(await db.task.count({ where: { dealId: deal.id } })).toBe(1);

    const [view] = await listAutomations(owner, "bulldog");
    expect(view!.trigger).toBe("When a card enters Proposal Sent on Sales pipeline");
    expect(view!.steps[0]).toMatch(/^Text the customer right away/);
    expect(view!.runs.length).toBe(5);
  });

  it("texts wait for texting hours (no Sundays)", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const quo = createMockQuoClient();
    setQuoClient(quo);
    await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100" } });
    await saveAutomation(owner, "bulldog", null, { name: "Hello", board: "deal", stageKey: "warm", actions: [{ type: "text_customer", message: "Thanks {first_name}! Reply STOP to opt out." }] });
    const deal = await createDeal(owner, "bulldog", dealInput({ stage: "warm" }));
    await fire(SUNDAY);
    expect(quo.sent).toEqual([]);
    const run = await db.automationRun.findFirstOrThrow({ where: { dealId: deal.id } });
    expect(run.status).toBe("pending");
    expect(run.dueAt.toISOString()).toBe("2030-01-07T14:00:00.000Z"); // Monday 9 am Eastern
    await runDueAutomations(new Date("2030-01-07T14:05:00Z"));
    expect(quo.sent.map((s) => s.content)).toEqual(["Thanks Dana! Reply STOP to opt out."]);
  });

  it("Degree leads: emails the customer and moves the card; chains stop after three moves", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const email = createMockEmailClient();
    setEmailClient(email);
    const customer = await db.customer.create({ data: { name: "Pat Sample", email: "pat@example.test" } });
    const lead = await db.lead.create({ data: { customerId: customer.id, title: "AC not cooling", trade: "hvac" } });

    await saveAutomation(owner, "degree", null, {
      name: "Scheduled email", board: "lead", stageKey: "estimate_scheduled",
      actions: [{ type: "email_customer", subject: "See you soon, {first_name}", message: "We'll be at {address} soon." }, { type: "move_stage", to: "follow_up" }],
    });
    await saveAutomation(owner, "degree", null, { name: "Bounce back", board: "lead", stageKey: "follow_up", actions: [{ type: "move_stage", to: "estimate_scheduled" }] });

    await changeStage(owner, lead.id, "estimate_scheduled");
    // Each move adds an event; keep playing them until none are left.
    for (let i = 0; i < 10 && (await fire()); i++);
    expect(email.sent[0]).toMatchObject({ to: "pat@example.test", subject: "See you soon, Pat" });
    // estimate_scheduled (depth 0) -> follow_up (1) -> estimate_scheduled (2) -> follow_up (3, stopped)
    expect(email.sent.length).toBe(2);
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).stage).toBe("follow_up");
    expect(await db.activity.count({ where: { leadId: lead.id, type: "automation" } })).toBe(2);
  });

  it("checks what it's given, and only the owner changes them", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await saveJobLabel(owner, "degree", null, { name: "Degree label", color: "blue" });
    const degreeLabel = await db.jobLabel.findFirstOrThrow({ where: { companyId: "degree" } });
    const base = { name: "X", board: "deal" as const, stageKey: "warm" };

    await expect(saveAutomation(office, "bulldog", null, { ...base, actions: [{ type: "alert_team", message: "hi" }] })).rejects.toThrow(/owner/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, stageKey: "nope", actions: [{ type: "alert_team", message: "hi" }] })).rejects.toThrow(/stage on that pipeline/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, board: "lead", actions: [{ type: "alert_team", message: "hi" }] })).rejects.toThrow(/pipeline this company has/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [] })).rejects.toThrow(/at least one/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "move_stage", to: "warm" }] })).rejects.toThrow(/started the automation/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "move_stage", to: "won" }] })).rejects.toThrow(/Won/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "move_stage", to: "estimate_scheduled_x" }] })).rejects.toThrow(/same pipeline/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "add_label", labelId: degreeLabel.id }] })).rejects.toThrow(/labels/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "alert_team", message: "hi", discord: true }] })).rejects.toThrow(/Discord/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "alert_team", message: "hi", bell: false }] })).rejects.toThrow(/how to alert/);
    await expect(saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "create_task", title: "t", assignedToId: degreeOnly.id }] })).rejects.toThrow(/works for this company/);

    const { automation } = await saveAutomation(owner, "bulldog", null, { ...base, actions: [{ type: "alert_team", message: "hi" }] }, "mcp");
    expect(automation).toMatchObject({ active: true, createdVia: "mcp" });
    await expect(setAutomationActive(office, "bulldog", automation.id, false)).rejects.toThrow(/owner/);
    await setAutomationActive(owner, "bulldog", automation.id, false);
    const deal = await createDeal(owner, "bulldog", dealInput({ stage: "warm" }));
    expect(await fire()).toBe(0); // switched off: nothing happens
    expect(await db.automationRun.count({ where: { dealId: deal.id } })).toBe(0);
    await expect(deleteAutomation(office, "bulldog", automation.id)).rejects.toThrow(/owner/);
    await deleteAutomation(owner, "bulldog", automation.id);
    expect(await db.automation.count()).toBe(0);
  });
});
