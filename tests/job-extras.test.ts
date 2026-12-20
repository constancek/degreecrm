import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { USUAL_LABELS } from "@/lib/job-label-colors";
import { addJobFile, addUsualLabels, deleteJobFile, finishDirectJobUpload, newJobFilePath, startDirectJobUpload, deleteJobLabel, jobFile, jobFiles, listJobLabels, saveJobLabel, setDealLabel, setJobFileOnWorkOrder, setJobLabel, startCrewLink, stopCrewLink, workOrder, workOrderByToken, workOrderFileByToken } from "@/lib/services/job-extras";
import { deleteRemodelJob } from "@/lib/services/remodel-jobs";
import { approveWithoutSignature, createQuote, saveQuoteItem } from "@/lib/services/quotes";
import { acceptChangeOrderWithoutSignature, createChangeOrder, saveChangeOrderItem } from "@/lib/services/change-orders";
import { makeUser, resetDb } from "./helpers";

const blobs = createMemoryBlobStore();
beforeAll(() => setBlobStore(blobs));
beforeEach(resetDb);
afterAll(async () => {
  setBlobStore(null);
  await db.$disconnect();
});

const item = (extra: object = {}) => ({ name: "Cabinets", description: "", qty: 1, unit: "ea", unitCents: 1_000_000, taxable: true, optional: false, textOnly: false, packageId: null, ...extra });
const png = { name: "before.png", type: "image/png", bytes: Buffer.from("png-bytes") };

async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Sam Sample", phone: "+15135550188" } });
  const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1001", customerId: customer.id, title: "Hall bath", status: "scheduled", totalCents: 0, depositCents: 0 } });
  return { owner, job, customer };
}

describe("job labels", () => {
  it("the owner sets them up; anyone in the company tags jobs", async () => {
    const { owner, job } = await setup();
    expect(await addUsualLabels(owner, "bulldog")).toBe(USUAL_LABELS.length);
    expect(await addUsualLabels(owner, "bulldog")).toBe(0);
    await saveJobLabel(owner, "bulldog", null, { name: "Waiting on tile", color: "sky" });
    await expect(saveJobLabel(owner, "bulldog", null, { name: "waiting ON tile", color: "red" })).rejects.toThrow(/already a label/);
    const labels = await listJobLabels(owner, "bulldog");
    expect(labels).toHaveLength(USUAL_LABELS.length + 1);
    const permit = labels.find((l) => l.name === "Permit Pend.")!;

    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(saveJobLabel(office, "bulldog", null, { name: "Mine", color: "gray" })).rejects.toThrow(/Only the owner/);
    await setJobLabel(office, job.id, permit.id, true);
    await setJobLabel(office, job.id, permit.id, true);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id }, include: { labels: true } })).labels.map((l) => l.name)).toEqual(["Permit Pend."]);
    await setJobLabel(office, job.id, permit.id, false);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id }, include: { labels: true } })).labels).toHaveLength(0);

    // Deleting a label takes it off the jobs.
    await setJobLabel(owner, job.id, permit.id, true);
    await deleteJobLabel(owner, "bulldog", permit.id);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id }, include: { labels: true } })).labels).toHaveLength(0);

    // Other company: no access.
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(setJobLabel(degreeOnly, job.id, labels[0]!.id, true)).rejects.toThrow(/not found/);
    await expect(listJobLabels(degreeOnly, "bulldog")).rejects.toThrow();
  });
});

describe("deal labels", () => {
  it("the same labels go on deals; deleting one takes it off both", async () => {
    const { owner, job, customer } = await setup();
    await saveJobLabel(owner, "bulldog", null, { name: "Hot lead", color: "red" });
    const [hot] = await listJobLabels(owner, "bulldog");
    const deal = await db.deal.create({ data: { companyId: "bulldog", customerId: customer.id, title: "Kitchen" } });
    await setDealLabel(owner, deal.id, hot!.id, true);
    await setJobLabel(owner, job.id, hot!.id, true);
    expect((await listJobLabels(owner, "bulldog"))[0]!._count).toEqual({ jobs: 1, deals: 1, leads: 0 });
    expect((await db.activity.findMany({ where: { dealId: deal.id, type: "deal_label" } })).length).toBe(1);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(setDealLabel(degreeOnly, deal.id, hot!.id, true)).rejects.toThrow(/not found/);
    await deleteJobLabel(owner, "bulldog", hot!.id);
    expect((await db.deal.findUniqueOrThrow({ where: { id: deal.id }, include: { labels: true } })).labels).toHaveLength(0);
  });
});

describe("job files", () => {
  it("direct uploads: only under the job's folder; checks what arrived; lists it once", async () => {
    const { owner, job } = await setup();
    await expect(startDirectJobUpload(owner, job.id, "jobs/other/x.png")).rejects.toThrow(/can't go there/);
    await expect(startDirectJobUpload(owner, job.id, `jobs/${job.id}/../x.png`)).rejects.toThrow(/can't go there/);
    const path = newJobFilePath(job.id, "plan set.pdf");
    expect(path.startsWith(`jobs/${job.id}/`)).toBe(true);
    expect((await startDirectJobUpload(owner, job.id, path)).maximumSizeInBytes).toBe(10 * 1024 * 1024);

    await expect(finishDirectJobUpload(owner, job.id, { pathname: path, name: "plan set.pdf" })).rejects.toThrow(/didn't arrive/);
    await blobs.put(path, Buffer.alloc(9 * 1024 * 1024), "application/pdf");
    await finishDirectJobUpload(owner, job.id, { pathname: path, name: "plan set.pdf" });
    await finishDirectJobUpload(owner, job.id, { pathname: path, name: "plan set.pdf" });
    const files = await jobFiles(owner, job.id);
    expect(files.map((f) => [f.name, f.size, f.contentType])).toEqual([["plan set.pdf", 9 * 1024 * 1024, "application/pdf"]]);

    const bad = newJobFilePath(job.id, "page.html");
    await blobs.put(bad, Buffer.from("<html>"), "text/html");
    await expect(finishDirectJobUpload(owner, job.id, { pathname: bad, name: "page.html" })).rejects.toThrow(/Photos and PDFs/);
    expect(await blobs.stat(bad)).toBeNull();
    const huge = newJobFilePath(job.id, "huge.png");
    await blobs.put(huge, Buffer.alloc(10 * 1024 * 1024 + 1), "image/png");
    await expect(finishDirectJobUpload(owner, job.id, { pathname: huge, name: "huge.png" })).rejects.toThrow(/10 MB/);
    expect(await blobs.stat(huge)).toBeNull();
  });

  it("keeps photos and PDFs on the job; checks type and size; cleans up", async () => {
    const { owner, job } = await setup();
    await expect(addJobFile(owner, job.id, { ...png, type: "text/html" })).rejects.toThrow(/Photos and PDFs/);
    await expect(addJobFile(owner, job.id, { ...png, bytes: Buffer.alloc(10 * 1024 * 1024 + 1) })).rejects.toThrow(/10 MB/);
    await addJobFile(owner, job.id, { ...png, name: "big.png", bytes: Buffer.alloc(5 * 1024 * 1024) });
    expect((await jobFiles(owner, job.id)).map((f) => f.name)).toEqual(["big.png"]);
    await deleteJobFile(owner, job.id, (await jobFiles(owner, job.id))[0]!.id);
    await addJobFile(owner, job.id, png);
    await addJobFile(owner, job.id, { name: "permit.pdf", type: "application/pdf", bytes: Buffer.from("%PDF") });
    const files = await jobFiles(owner, job.id);
    expect(files.map((f) => f.name).sort()).toEqual(["before.png", "permit.pdf"]);
    const photo = files.find((f) => f.name === "before.png")!;
    expect((await jobFile(owner, job.id, photo.id)).blob?.body.toString()).toBe("png-bytes");

    await setJobFileOnWorkOrder(owner, job.id, photo.id, true);
    expect((await workOrder(owner, job.id)).photos.map((p) => p.name)).toEqual(["before.png"]);

    const pdf = files.find((f) => f.name === "permit.pdf")!;
    await deleteJobFile(owner, job.id, pdf.id);
    expect(blobs.files.has(pdf.blobPath)).toBe(false);

    // Deleting the job removes the stored files too.
    await deleteRemodelJob(owner, job.id);
    expect(blobs.files.has(photo.blobPath)).toBe(false);
  });
});

describe("work order", () => {
  it("lists the approved scope (chosen options, accepted change orders) with no prices", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const customer = await db.customer.create({ data: { name: "Jay Sample" } });
    const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Kitchen" });
    await db.quote.update({ where: { id: q.id }, data: { crewNote: "Dog in the yard" } });
    await saveQuoteItem(owner, q.id, null, item({ description: "Shaker, white" }));
    await saveQuoteItem(owner, q.id, null, item({ name: "Spice rack", unitCents: 30_000, optional: true }));
    await saveQuoteItem(owner, q.id, null, item({ name: "Wine rack", unitCents: 50_000, optional: true }));
    const wine = (await db.quoteItem.findFirstOrThrow({ where: { quoteId: q.id, name: "Wine rack" } })).id;
    await approveWithoutSignature(owner, q.id, { signerName: "Jay Sample", optionIds: [wine] });
    const co = await createChangeOrder(owner, q.id, { title: "Extras" });
    await saveChangeOrderItem(owner, co.id, null, { name: "Pantry", description: "", qty: 1, unit: "ea", unitCents: 40_000, taxable: true });
    await saveChangeOrderItem(owner, co.id, null, { name: "Skip trim", description: "", qty: 1, unit: "ea", unitCents: -5_000, taxable: true });
    await acceptChangeOrderWithoutSignature(owner, co.id, { signerName: "Jay Sample" });

    const jobId = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).jobId!;
    const wo = await workOrder(owner, jobId);
    expect(wo.scope).toHaveLength(1);
    expect(wo.scope[0]!.items.map((i) => i.name)).toEqual(["Cabinets", "Wine rack"]);
    expect(wo.scope[0]!.crewNote).toBe("Dog in the yard");
    expect(wo.changes[0]!.items.map((i) => [i.name, i.credit])).toEqual([["Pantry", false], ["Skip trim", true]]);
    expect(JSON.stringify(wo)).not.toMatch(/unitCents|totalCents|1000000/);
  });
});

describe("crew work order link", () => {
  it("shows the work order without the customer's contact details or office notes; turns off", async () => {
    const { owner, job } = await setup();
    await db.job.update({ where: { id: job.id }, data: { notes: "Gate code 4411, customer is difficult" } });
    await addJobFile(owner, job.id, png);
    await addJobFile(owner, job.id, { name: "secret.png", type: "image/png", bytes: Buffer.from("x") });
    const files = await jobFiles(owner, job.id);
    const marked = files.find((f) => f.name === "before.png")!;
    const unmarked = files.find((f) => f.name === "secret.png")!;
    await setJobFileOnWorkOrder(owner, job.id, marked.id, true);

    expect(await workOrderByToken("nope-nope-nope-nope-nope")).toBeNull();
    const token = await startCrewLink(owner, job.id);
    expect(await startCrewLink(owner, job.id)).toBe(token); // same link while it's on
    expect((await workOrder(owner, job.id)).crewToken).toBe(token);

    const wo = (await workOrderByToken(token))!;
    expect(wo.job.title).toBe("Hall bath");
    expect(wo.customer).toBeNull();
    const text = JSON.stringify(wo);
    expect(text).not.toMatch(/Sam Sample|5135550188|Gate code/);
    expect(wo.photos.map((p) => p.name)).toEqual(["before.png"]);
    expect((await workOrderFileByToken(token, marked.id))?.blob?.body.toString()).toBe("png-bytes");
    expect(await workOrderFileByToken(token, unmarked.id)).toBeNull();

    await stopCrewLink(owner, job.id);
    expect(await workOrderByToken(token)).toBeNull();
    expect(await workOrderFileByToken(token, marked.id)).toBeNull();
    expect(await startCrewLink(owner, job.id)).not.toBe(token); // a new link, the old one stays dead
  });

  it("only people in the company can turn it on", async () => {
    const { job } = await setup();
    const tech = await makeUser("tech", "t@x.test");
    await expect(startCrewLink(tech, job.id)).rejects.toThrow(/not found/i);
  });
});
