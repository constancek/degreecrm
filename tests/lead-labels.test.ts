import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { listJobLabels, saveJobLabel, setLeadLabel } from "@/lib/services/job-extras";
import { listBoardLeads } from "@/lib/services/leads";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("lead labels (Degree)", () => {
  it("the owner makes Degree labels, the office tags leads, they show on the board; Bulldog labels can't go on leads", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const tech = await makeUser("tech", "t@x.test");
    const customer = await db.customer.create({ data: { name: "Pat Sample" } });
    const lead = await db.lead.create({ data: { customerId: customer.id, title: "AC not cooling", trade: "hvac" } });

    await saveJobLabel(owner, "degree", null, { name: "Hot lead", color: "red" });
    await saveJobLabel(owner, "bulldog", null, { name: "Permit", color: "blue" });
    const hot = await db.jobLabel.findFirstOrThrow({ where: { companyId: "degree" } });
    const bulldogLabel = await db.jobLabel.findFirstOrThrow({ where: { companyId: "bulldog" } });

    await setLeadLabel(owner, lead.id, hot.id, true);
    expect((await listBoardLeads(owner)).find((l) => l.id === lead.id)!.labels.map((l) => l.name)).toEqual(["Hot lead"]);
    expect((await listJobLabels(owner, "degree"))[0]!._count.leads).toBe(1);
    expect(await db.activity.count({ where: { leadId: lead.id, type: "lead_label" } })).toBe(1);

    await expect(setLeadLabel(owner, lead.id, bulldogLabel.id, true)).rejects.toThrow(/Label not found/);
    await expect(setLeadLabel(tech, lead.id, hot.id, false)).rejects.toThrow(/office/);

    await setLeadLabel(owner, lead.id, hot.id, false);
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id }, include: { labels: true } })).labels).toEqual([]);
  });
});
