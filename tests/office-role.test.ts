// What office staff can and can't do, per company.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { assignLead, createLead, listBoardLeads } from "@/lib/services/leads";
import { listInvoices } from "@/lib/services/invoices";
import { listRemodelJobs } from "@/lib/services/remodel-jobs";
import { saveCompanyDetails } from "@/lib/services/company";
import { addStaff, isAllowedToSignIn, listFieldStaff, listTeam, updateStaff } from "@/lib/services/users";
import { scheduleVisit } from "@/lib/services/visits";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const lead = { title: "No heat", trade: "hvac", source: "phone", customer: { name: "Pat Doe", phone: "5135550142", type: "residential" }, property: { street: "1 Main St" } } as never;

describe("office staff", () => {
  it("runs the service side when they work in Degree", async () => {
    const office = await makeUser("office", "d@x.test", ["degree"]);
    const tech = await makeUser("tech", "t@x.test");
    const l = await createLead(office, lead);
    expect(l.assignedToId).toBeNull();
    expect(await listBoardLeads(office)).toHaveLength(1);
    await assignLead(office, l.id, tech.id);
    const start = new Date(Date.now() + 86_400_000);
    await scheduleVisit(office, { leadId: l.id, kind: "estimate", techId: tech.id, start, end: new Date(start.getTime() + 3_600_000), textCustomer: false } as never);
    await expect(saveCompanyDetails(office, {})).rejects.toThrow("Only the owner");
    await expect(listRemodelJobs(office, { companyId: "bulldog" })).rejects.toThrow("access");
  });

  it("keeps Bulldog-only staff out of Degree", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    const l = await createLead(owner, lead);
    expect(await listBoardLeads(office)).toHaveLength(0);
    await expect(createLead(office, lead)).rejects.toThrow("access");
    await expect(assignLead(office, l.id, null)).rejects.toThrow("Only the office");
    await expect(scheduleVisit(office, { leadId: l.id } as never)).rejects.toThrow("Only the office");
    expect(await listInvoices(office, { companyId: "bulldog" })).toEqual([]);
  });

  it("is managed by the owner only", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const added = await addStaff(owner, { name: "Lee", email: "Lee@x.test", role: "office", companyIds: ["bulldog"] });
    expect(added).toMatchObject({ role: "office", companyIds: ["bulldog"], email: "lee@x.test" });
    expect(await isAllowedToSignIn("lee@x.test")).toBe(true);
    expect((await listFieldStaff()).map((u) => u.email)).toEqual(["o@x.test"]);
    await expect(addStaff(owner, { name: "X", email: "x@x.test", role: "office", companyIds: [] })).rejects.toThrow("Pick at least one company");
    await expect(addStaff(owner, { name: "X", email: "x@x.test", role: "office", companyIds: ["nope"] })).rejects.toThrow("Pick a company");
    await expect(updateStaff(owner, owner.id, { role: "tech", companyIds: [], active: false })).rejects.toThrow("owner's access");
    const lee = { kind: "user" as const, ...added };
    await expect(updateStaff(lee, added.id, { role: "office", companyIds: ["degree", "bulldog"], active: true })).rejects.toThrow("Only the owner");
    await expect(listTeam(lee)).rejects.toThrow("Only the owner");
    await updateStaff(owner, added.id, { role: "tech", companyIds: ["bulldog"], active: false });
    expect(await db.user.findUniqueOrThrow({ where: { id: added.id } })).toMatchObject({ role: "tech", companyIds: ["degree"], active: false });
    expect(await isAllowedToSignIn("lee@x.test")).toBe(false);
  });
});
