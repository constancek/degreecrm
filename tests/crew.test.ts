// Crew paperwork: private link, W-9 and bank numbers, review, who can see what.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { addWorker, addWorkerFile, approveWorker, askForChanges, getCrewMember, listCrew, readWorkerFile, revealBank, revealTin, saveCrewSettings, sendNewLink, setWorkerActive, updateWorker, type WorkerInput } from "@/lib/services/crew";
import { loadInvite, onboardingState, removeFromWorker, saveStep, uploadFromWorker, validRouting } from "@/lib/services/onboarding";
import { daysUntil } from "@/lib/crew-labels";
import { makeUser, resetDb } from "./helpers";

process.env.DATA_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
const quo = createMockQuoClient();
const blobs = createMemoryBlobStore();
const meta = { ip: "203.0.113.5", userAgent: "test" };

beforeEach(async () => {
  await resetDb();
  await db.company.updateMany({ data: { agreementText: "", agreementVersion: 1, textFrom: "", legalName: "", phone: "" } });
  quo.sent.length = 0;
  blobs.files.clear();
  setQuoClient(quo);
  setBlobStore(blobs);
});
afterAll(async () => {
  await db.company.updateMany({ data: { agreementText: "", agreementVersion: 1, textFrom: "", legalName: "", phone: "" } });
  await db.$disconnect();
});

const input = (over: Partial<WorkerInput> = {}): WorkerInput => ({ kind: "sub", firstName: "Sam", lastName: "Rivera", phone: "(513) 555-0177", email: "", trade: "Tile", payType: "job", payRateCents: 0, companyIds: ["bulldog"], notes: "", ...over });
const file = (kind: string, extra: Record<string, string> = {}, type = "image/jpeg", bytes = 10) => {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("file", new File([new Uint8Array(bytes)], "photo.jpg", { type }));
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
};
const addr = { street: "1 Test St", city: "Cincinnati", state: "OH", zip: "45202" };
const about = { firstName: "Sam", lastName: "Rivera", businessName: "", email: "", ...addr, emergencyName: "", emergencyPhone: "" };
const w9 = { legalName: "Sam Rivera", businessName: "", taxClass: "individual", llcClass: "", otherClass: "", exemptPayeeCode: "", fatcaCode: "", ...addr, tinType: "ssn", tin: "219-09-9999", backupWithholding: false, certify: true, signatureName: "sam rivera" };
const bank = { method: "direct_deposit", handle: "", mailAddress: "", bankName: "Test Bank", accountType: "checking", routing: "021000021", account: "000123456789" };
const tokenOf = (link: string) => link.split("/onboard/")[1]!;

async function fillOut(token: string, companies = ["bulldog"]) {
  await saveStep(token, "about", about, meta);
  await saveStep(token, "w9", w9, meta);
  await uploadFromWorker(token, file("id_front"));
  for (const companyId of companies) await saveStep(token, "agreement", { companyId, version: 1, safetyAck: true, signatureName: "Sam Rivera" }, meta);
  await saveStep(token, "payment", bank, meta);
  return saveStep(token, "submit", {}, meta);
}

describe("paperwork", () => {
  it("goes from link to approved, with numbers encrypted and never sent back", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { worker, link } = await addWorker(owner, input(), { sendText: false });
    expect(link).toMatch(/\/onboard\/.{30,}$/);
    const token = tokenOf(link);
    await expect(approveWorker(owner, worker.id)).rejects.toThrow(/Still missing: Address, W-9, Photo ID, Bulldog agreement, How they get paid/);
    await expect(saveStep(token, "submit", {}, meta)).rejects.toThrow(/Still need your address, the W-9/);

    const state = await fillOut(token);
    expect(state.worker.status).toBe("submitted");
    const sent = JSON.stringify(state);
    for (const secret of ["219099999", "000123456789", "021000021"]) expect(sent).not.toContain(secret);
    expect(state.w9?.tinLast4).toBe("9999");
    const raw = JSON.stringify([await db.workerW9.findMany(), await db.workerPayout.findMany(), await db.workerLog.findMany()]);
    for (const secret of ["219099999", "219-09-9999", "000123456789", "021000021"]) expect(raw).not.toContain(secret);

    const member = await getCrewMember(owner, worker.id);
    expect(JSON.stringify(member)).not.toContain("Enc");
    expect(member.required.every((r) => r.ok)).toBe(true);
    expect((await revealTin(owner, worker.id)).tin).toBe("219-09-9999");
    expect(await revealBank(owner, worker.id)).toEqual({ routing: "021000021", account: "000123456789" });
    expect((await db.workerLog.findMany({ where: { action: { startsWith: "Viewed" } } })).map((l) => l.action).sort()).toEqual(["Viewed bank account numbers", "Viewed full SSN"]);

    await approveWorker(owner, worker.id);
    await expect(saveStep(token, "payment", { ...bank, method: "zelle", handle: "x@y.test" }, meta)).rejects.toThrow(/approved/);
    await expect(uploadFromWorker(token, file("id_front"))).rejects.toThrow(/already approved/);
    // Renewals still come in, and replace the old one.
    await uploadFromWorker(token, file("coi", { expiresOn: "2027-01-01" }));
    await uploadFromWorker(token, file("coi", { expiresOn: "2028-01-01" }));
    expect((await getCrewMember(owner, worker.id)).documents.filter((d) => d.kind === "coi").map((d) => d.expiresOn)).toEqual(["2028-01-01"]);
    expect(blobs.files.size).toBe(2);
  });

  it("checks the numbers and signatures", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const token = tokenOf((await addWorker(owner, input(), { sendText: false })).link);
    const bad = (step: string, data: unknown) => saveStep(token, step, data, meta).then(() => null, (e) => [e.message, e.field]);
    expect(await bad("w9", { ...w9, tin: "123-45-6789" })).toEqual(["That number doesn't look real.", "tin"]);
    expect(await bad("w9", { ...w9, tin: "" })).toEqual(["Enter your SSN", "tin"]);
    expect(await bad("w9", { ...w9, certify: false })).toEqual(["Check the box to certify", "certify"]);
    expect(await bad("w9", { ...w9, signatureName: "Someone Else" })).toEqual(["Type your name exactly as on line 1 to sign", "signatureName"]);
    expect(await bad("w9", { ...w9, taxClass: "llc" })).toEqual(["Pick how your LLC is taxed", "llcClass"]);
    expect((await bad("payment", { ...bank, routing: "123456789" }))?.[1]).toBe("routing");
    expect((await bad("agreement", { companyId: "degree", version: 1, safetyAck: true, signatureName: "Sam Rivera" }))?.[0]).toMatch(/isn't on your paperwork/);
    expect(validRouting("000000000")).toBe(false);
    // Signing again without retyping keeps the number on file; switching to EIN asks for it.
    await saveStep(token, "w9", w9, meta);
    expect((await saveStep(token, "w9", { ...w9, tin: "" }, meta)).w9?.tinLast4).toBe("9999");
    expect(await bad("w9", { ...w9, tin: "", tinType: "ein" })).toEqual(["Enter your EIN", "tin"]);
    // Files
    await expect(uploadFromWorker(token, file("id_front", {}, "text/html"))).rejects.toThrow(/photo/);
    await expect(uploadFromWorker(token, file("id_front", {}, "image/png", 5 * 1024 * 1024))).rejects.toThrow(/too big/);
    await expect(uploadFromWorker(token, file("coi"))).rejects.toThrow(/expiration/);
    await expect(uploadFromWorker(token, file("other"))).rejects.toThrow(/Unknown/);
  });

  it("only the newest link works, and not after deactivating", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { worker, link } = await addWorker(owner, input(), { sendText: false });
    const next = await sendNewLink(owner, worker.id, { sendText: false });
    expect(await loadInvite(tokenOf(link))).toBeNull();
    expect(await loadInvite(tokenOf(next.link))).not.toBeNull();
    await setWorkerActive(owner, worker.id, false);
    expect(await loadInvite(tokenOf(next.link))).toBeNull();
    await expect(saveStep(tokenOf(next.link), "about", about, meta)).rejects.toThrow(/expired/);
    await setWorkerActive(owner, worker.id, true);
    const third = tokenOf((await sendNewLink(owner, worker.id, { sendText: false })).link);
    await db.workerInvite.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await loadInvite(third)).toBeNull();
    expect(await loadInvite("short")).toBeNull();
  });

  it("one worker's link can't touch another's files", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const a = await addWorker(owner, input(), { sendText: false });
    const b = await addWorker(owner, input({ phone: "5135550178", firstName: "Ana" }), { sendText: false });
    const s = await uploadFromWorker(tokenOf(a.link), file("id_front"));
    await expect(removeFromWorker(tokenOf(b.link), s.docs[0]!.id)).rejects.toThrow(/not found/i);
    await removeFromWorker(tokenOf(a.link), s.docs[0]!.id);
    expect(blobs.files.size).toBe(0);
  });

  it("a changed agreement has to be signed again; the signed copy keeps its wording", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { worker, link } = await addWorker(owner, input({ companyIds: ["bulldog", "degree"] }), { sendText: false });
    await fillOut(tokenOf(link), ["bulldog", "degree"]);
    const text = `New wording for {{contractor}} with {{company}}. ${"Work safely. ".repeat(30)}`;
    expect(await saveCrewSettings(owner, "bulldog", { legalName: "Bulldog Test LLC", phone: "", textFrom: "", agreementText: text })).toEqual({ newVersion: true });
    expect(await saveCrewSettings(owner, "bulldog", { legalName: "Bulldog Test LLC", phone: "", textFrom: "", agreementText: text })).toEqual({ newVersion: false });
    await expect(approveWorker(owner, worker.id)).rejects.toThrow("Still missing: Bulldog agreement");
    const w = await db.worker.findUniqueOrThrow({ where: { id: worker.id } });
    const s = await onboardingState(w);
    expect(s.companies.find((c) => c.id === "bulldog")).toMatchObject({ version: 2, signed: null });
    expect(s.companies.find((c) => c.id === "bulldog")!.text).toContain("New wording for Sam Rivera with Bulldog Test LLC.");
    await expect(saveStep(tokenOf(link), "agreement", { companyId: "bulldog", version: 1, safetyAck: true, signatureName: "Sam Rivera" }, meta)).rejects.toThrow(/just updated/);
    expect((await db.workerAgreement.findFirstOrThrow({ where: { companyId: "bulldog" } })).textSnapshot).toContain("INDEPENDENT CONTRACTOR AGREEMENT");
  });
});

describe("office", () => {
  it("texts only from that company's own number", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const a = await addWorker(owner, input(), { sendText: true });
    expect(a).toMatchObject({ sent: false, reason: "Bulldog has no texting number in Settings yet" });
    expect(quo.sent).toHaveLength(0);
    await saveCrewSettings(owner, "bulldog", { legalName: "", phone: "", textFrom: "513-555-0100", agreementText: (await onboardingState(a.worker)).companies[0]!.text });
    // Test mode: only the company's test numbers get texts.
    const held = await askForChanges(owner, a.worker.id, "Retake the ID photo.", { sendText: true });
    expect(held).toMatchObject({ sent: false, reason: expect.stringMatching(/test mode/) });
    expect(quo.sent).toHaveLength(0);
    await db.company.update({ where: { id: "bulldog" }, data: { testPhones: ["+15135550177"] } });
    const r = await askForChanges(owner, a.worker.id, "Retake the ID photo.", { sendText: true });
    expect(r?.sent).toBe(true);
    expect(quo.sent[0]).toMatchObject({ to: "+15135550177" });
    expect(quo.sent[0]!.content).toContain("Retake the ID photo.");
  });

  it("keeps companies, techs and private numbers apart", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const degreeOffice = await makeUser("office", "d@x.test", ["degree"]);
    const bulldogOffice = await makeUser("office", "b@x.test", ["bulldog"]);
    const tech = await makeUser("tech", "t@x.test");
    const { worker, link } = await addWorker(owner, input(), { sendText: false });
    await fillOut(tokenOf(link));
    const doc = (await getCrewMember(bulldogOffice, worker.id)).documents[0]!;
    for (const who of [degreeOffice, tech]) {
      await expect(getCrewMember(who, worker.id)).rejects.toThrow(/not found/i);
      await expect(readWorkerFile(who, doc.id)).rejects.toThrow(/not found/i);
      await expect(listCrew(who, { companyId: "bulldog" })).rejects.toThrow(/access/);
      await expect(addWorkerFile(who, worker.id, "coi", file("coi", { expiresOn: "2027-01-01" }))).rejects.toThrow(/not found/i);
    }
    expect((await readWorkerFile(bulldogOffice, doc.id)).mime).toBe("image/jpeg");
    await expect(revealTin(bulldogOffice, worker.id)).rejects.toThrow(/Only the owner/);
    await expect(revealBank(bulldogOffice, worker.id)).rejects.toThrow(/Only the owner/);
    await expect(addWorker(bulldogOffice, input({ phone: "5135550179", companyIds: ["degree"] }), { sendText: false })).rejects.toThrow(/access/);
    // Someone who only sees Bulldog can't drop the Degree side by saving.
    await updateWorker(owner, worker.id, input({ companyIds: ["bulldog", "degree"] }));
    await updateWorker(bulldogOffice, worker.id, input({ trade: "Stone" }));
    expect((await db.worker.findUniqueOrThrow({ where: { id: worker.id } })).companyIds.sort()).toEqual(["bulldog", "degree"]);
  });

  it("finds people and refuses duplicate phone numbers", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { worker } = await addWorker(owner, input(), { sendText: false });
    await expect(addWorker(owner, input({ firstName: "Copy" }), { sendText: false })).rejects.toThrow("Sam Rivera already has that phone number");
    for (const q of ["sam riv", "tile", "555-0177", "(513) 555"]) expect((await listCrew(owner, { companyId: "bulldog", q })).map((w) => w.id), q).toEqual([worker.id]);
    expect(await listCrew(owner, { companyId: "bulldog", q: "nobody" })).toEqual([]);
    expect(await listCrew(owner, { companyId: "degree" })).toEqual([]);
    await setWorkerActive(owner, worker.id, false);
    expect(await listCrew(owner, { companyId: "bulldog" })).toEqual([]);
    expect(await listCrew(owner, { companyId: "bulldog", filter: "inactive" })).toHaveLength(1);
    await addWorker(owner, input({ firstName: "New" }), { sendText: false });
    await expect(setWorkerActive(owner, worker.id, true)).rejects.toThrow(/already has that phone/);
  });
});

it("counts days in Cincinnati time", () => {
  const lateEvening = new Date("2026-12-13T03:00:00Z"); // Dec 12, 10 PM Eastern
  expect(daysUntil("2026-12-12", lateEvening)).toBe(0);
  expect(daysUntil("2026-12-11", lateEvening)).toBe(-1);
});
