import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { createCustomer } from "@/lib/services/customers";
import { createDeal } from "@/lib/services/deals";
import { assignLead, createLead } from "@/lib/services/leads";
import { addPhoto, deletePhoto, listPhotos, photoCounts, photoImage, photoTargets, refilePhoto } from "@/lib/services/photos";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

let blobs: ReturnType<typeof createMemoryBlobStore>;
beforeEach(async () => {
  await resetDb();
  blobs = createMemoryBlobStore();
  setBlobStore(blobs);
});
afterEach(() => setBlobStore(null));
afterAll(() => db.$disconnect());

const jpeg = (n = 2000) => ({ type: "image/jpeg", bytes: Buffer.alloc(n, 1) });
let seq = 0;
const shot = (over: object) => ({ clientId: `test-photo-${++seq}`, takenAt: new Date(Date.now() - 60_000), photo: jpeg(), thumb: jpeg(200), ...over }) as Parameters<typeof addPhoto>[1];

const person = { name: "Pat Doe", phone: "5135550142", email: "", type: "residential" as const, notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" };
const remodelJob = { title: "Kitchen", customerName: "", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" };
const dealInput = { title: "Bath remodel", customerName: "Dana Sample", customerPhone: "(513) 555-0141", customerEmail: "", street: "4 Test Ave", city: "Mason", state: "OH", zip: "45040", source: "", stage: "cold" as const, valueCents: 0, notes: "" };

describe("site photos", () => {
  it("files photos as estimate, project or uncategorized; a retried upload is the same photo; tabs count them", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const c = await createCustomer(owner, person);
    const lead = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac" });
    const deal = await createDeal(owner, "bulldog", dealInput);
    const job = await createRemodelJob(owner, "bulldog", remodelJob, { customerId: c.id });

    const a = await addPhoto(owner, shot({ category: "estimate", companyId: "ignored", leadId: lead.id }));
    expect(a).toMatchObject({ companyId: "degree", leadId: lead.id, category: "estimate", uploadedByName: expect.any(String) });
    const b = await addPhoto(owner, shot({ category: "estimate", companyId: "bulldog", dealId: deal.id }));
    const p = await addPhoto(owner, shot({ category: "project", companyId: "bulldog", jobId: job.id }));
    const u = await addPhoto(owner, shot({ category: "uncategorized", companyId: "bulldog" }));
    expect([b.companyId, p.companyId, u.companyId]).toEqual(["bulldog", "bulldog", "bulldog"]);
    expect(blobs.files.size).toBe(8); // photo + thumbnail each

    // Signal dropped after the server saved it: the phone sends it again.
    const again = await addPhoto(owner, shot({ clientId: u.clientId, category: "uncategorized", companyId: "bulldog" }));
    expect(again.id).toBe(u.id);
    expect(await db.photo.count()).toBe(4);

    expect(await photoCounts(owner, "bulldog")).toEqual({ all: 3, estimate: 1, project: 1, uncategorized: 1 });
    expect((await listPhotos(owner, { companyId: "bulldog", category: "uncategorized" })).photos.map((x) => x.id)).toEqual([u.id]);
    expect((await listPhotos(owner, { jobId: job.id })).total).toBe(1);

    // Filing the uncategorized one on the job.
    await refilePhoto(owner, u.id, { category: "project", companyId: "bulldog", jobId: job.id });
    expect(await photoCounts(owner, "bulldog")).toEqual({ all: 3, estimate: 1, project: 2, uncategorized: 0 });

    // A deleted record leaves its photos unfiled, not lost.
    await db.deal.delete({ where: { id: deal.id } });
    expect((await photoCounts(owner, "bulldog")).uncategorized).toBe(1);

    expect((await photoImage(owner, p.id, "thumb"))?.blob.body.length).toBe(200);
    await deletePhoto(owner, p.id);
    expect(await db.photo.findUnique({ where: { id: p.id } })).toBeNull();
    expect(blobs.files.size).toBe(6);
  });

  it("checks what's sent: a category needs its record, only photos, size caps", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await expect(addPhoto(owner, shot({ category: "project", companyId: "bulldog" }))).rejects.toThrow(/Pick the project/);
    await expect(addPhoto(owner, shot({ category: "estimate", companyId: "bulldog" }))).rejects.toThrow(/Pick the estimate/);
    await expect(addPhoto(owner, shot({ category: "uncategorized", companyId: "bulldog", photo: { type: "application/pdf", bytes: Buffer.alloc(10) } }))).rejects.toThrow(/Photos only/);
    await expect(addPhoto(owner, shot({ category: "uncategorized", companyId: "bulldog", photo: jpeg(5 * 1024 * 1024) }))).rejects.toThrow(/up to/);
    await expect(addPhoto(owner, shot({ category: "uncategorized", companyId: "bulldog", clientId: "x" }))).rejects.toThrow(/Bad photo id/);
    // A phone clock in the future is clamped to now.
    const p = await addPhoto(owner, shot({ category: "uncategorized", companyId: "bulldog", takenAt: new Date(Date.now() + 86_400_000) }));
    expect(p.takenAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("each person sees and files only their own company's work; techs only work they're on", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const bulldogOffice = await makeUser("office", "b@x.test", ["bulldog"]);
    const tech = await makeUser("tech", "t@x.test");
    const other = await makeUser("tech", "t2@x.test");
    const c = await createCustomer(owner, person);
    const mine = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac" });
    const theirs = await createLead(owner, { customerId: c.id, title: "Leak", trade: "plumbing" });
    await assignLead(owner, mine.id, tech.id);
    await assignLead(owner, theirs.id, other.id);
    const job = await createRemodelJob(owner, "bulldog", remodelJob, { customerId: c.id });

    // Bulldog office: Bulldog yes, Degree no.
    await addPhoto(bulldogOffice, shot({ category: "project", companyId: "bulldog", jobId: job.id }));
    await expect(addPhoto(bulldogOffice, shot({ category: "estimate", companyId: "degree", leadId: mine.id }))).rejects.toThrow(/not found/);
    await expect(addPhoto(bulldogOffice, shot({ category: "uncategorized", companyId: "degree" }))).rejects.toThrow(/access/);

    // Tech: their own lead and Degree uncategorized; not someone else's lead, not Bulldog.
    const onMine = await addPhoto(tech, shot({ category: "estimate", companyId: "degree", leadId: mine.id }));
    const loose = await addPhoto(tech, shot({ category: "uncategorized", companyId: "degree" }));
    await expect(addPhoto(tech, shot({ category: "estimate", companyId: "degree", leadId: theirs.id }))).rejects.toThrow(/not found/);
    await expect(addPhoto(tech, shot({ category: "project", companyId: "bulldog", jobId: job.id }))).rejects.toThrow(/not found/);
    await expect(addPhoto(tech, shot({ category: "uncategorized", companyId: "bulldog" }))).rejects.toThrow(/access/);
    const byOwner = await addPhoto(owner, shot({ category: "estimate", companyId: "degree", leadId: theirs.id }));

    expect((await listPhotos(tech)).photos.map((p) => p.id).sort()).toEqual([onMine.id, loose.id].sort());
    expect((await listPhotos(bulldogOffice)).total).toBe(1);
    expect((await listPhotos(owner)).total).toBe(4);
    await expect(photoImage(tech, byOwner.id, "full")).rejects.toThrow(/not found/);
    await expect(deletePhoto(other, onMine.id)).rejects.toThrow(/not found/);
    // A tech can't delete a photo someone else took, even on their own lead.
    await refilePhoto(owner, byOwner.id, { category: "estimate", companyId: "degree", leadId: mine.id });
    await expect(deletePhoto(tech, byOwner.id)).rejects.toThrow(/whoever took it/);

    const t = await photoTargets(tech, "degree");
    expect(t.estimates.map((e) => e.label)).toEqual(["No heat"]);
    await expect(photoTargets(tech, "bulldog")).rejects.toThrow(/access/);
    const b = await photoTargets(bulldogOffice, "bulldog");
    expect(b.projects.map((p) => p.value)).toEqual([`job:${job.id}`]);
  });
});
