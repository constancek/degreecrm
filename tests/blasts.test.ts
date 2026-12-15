// Phase 6 part 3: Bulldog blasts (one email / text to many contacts): drafts, audience from the contact-list filters,
// send now / schedule, the tick sending through test mode, opt-outs, texting hours, cancel, duplicate, open tracking.

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import * as B from "@/lib/services/blasts";
import { markOpened } from "@/lib/services/drips";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(() => {
  setQuoClient(null);
  setEmailClient(null);
});
afterAll(() => db.$disconnect());

const TUESDAY_11AM = new Date("2031-05-06T15:00:00Z");
const SUNDAY_11AM = new Date("2031-05-04T15:00:00Z");

async function setup() {
  const quo = createMockQuoClient();
  setQuoClient(quo);
  const mail = createMockEmailClient();
  mail.sent.length = 0;
  setEmailClient(mail);
  await db.company.update({
    where: { id: "bulldog" },
    data: { textFrom: "+15135550100", emailFrom: "office@bulldog.test", testPhones: ["+15135550151", "+15135550152"], testEmails: ["ann@example.test", "bo@example.test", "cy@example.test"] },
  });
  const owner = await makeUser("owner", "owner@x.test");
  const ann = await db.customer.create({ data: { name: "Ann Able", email: "ann@example.test", phone: "+15135550151", contactKind: "homeowner", leadSource: "Google", tags: ["vip"] } });
  const bo = await db.customer.create({ data: { name: "Bo Baker", email: "bo@example.test", phone: "+15135550152", contactKind: "builder", leadSource: "Referral" } });
  const cy = await db.customer.create({ data: { name: "Cy Cole", email: "cy@example.test", phone: null, contactKind: "homeowner", leadSource: "Google", blastsOff: true } });
  const di = await db.customer.create({ data: { name: "Di Dunn", email: "di@example.test", phone: null, contactKind: "homeowner", archivedAt: new Date() } });
  return { quo, mail, owner, ann, bo, cy, di };
}

const draft = (extra: Partial<B.BlastInput> = {}): B.BlastInput => ({
  name: "Spring newsletter",
  method: "both",
  subject: "Hi {first-name}",
  body: "Spring is here, {first-name}.\nCall {company-phone}.",
  smsBody: "Hi {first-name}, spring deals at {company-name}.",
  audience: {},
  ...extra,
});

describe("drafts and audience", () => {
  it("only the owner works with blasts, and only for Bulldog", async () => {
    const { owner } = await setup();
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    await expect(B.saveBlast(office, "bulldog", null, draft())).rejects.toThrow(/owner/);
    await expect(B.saveBlast(owner, "degree", null, draft())).rejects.toThrow(/Bulldog/);
    await expect(B.saveBlast(owner, "bulldog", null, draft({ name: " " }))).rejects.toThrow(/name/);
  });

  it("previews who the filters reach and why some are skipped; archived contacts are left out", async () => {
    const { owner } = await setup();
    const all = await B.previewAudience(owner, "bulldog", "both", {});
    expect(all.contacts).toBe(3);
    expect(all.reach).toEqual({ email: 2, sms: 2 });
    expect(all.skipped).toEqual({ "the contact opted out of blasts": 2 });
    const homeowners = await B.previewAudience(owner, "bulldog", "email", { kind: "homeowner", source: "Google" });
    expect(homeowners.sample).toEqual(["Ann Able", "Cy Cole"]);
    expect((await B.previewAudience(owner, "bulldog", "email", { tag: "vip" })).sample).toEqual(["Ann Able"]);
    expect(B.describeAudience({ kind: "builder", tag: "vip" })).toBe("Contact type builder · Tag vip");
    expect(B.describeAudience({})).toBe("Every active contact");
  });

  it("checks the message before sending and fixes the recipient list when sent", async () => {
    const { owner, ann, bo } = await setup();
    const b = await B.saveBlast(owner, "bulldog", null, draft({ smsBody: "" }));
    await expect(B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM)).rejects.toThrow(/text message/);
    await B.saveBlast(owner, "bulldog", b.id, draft({ audience: { kind: "nobody-matches-this" as string, tag: "none" } }));
    await expect(B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM)).rejects.toThrow(/No contacts/);
    await B.saveBlast(owner, "bulldog", b.id, draft());
    const r = await B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM);
    expect(r.contacts).toBe(3);
    const rows = await db.blastRecipient.findMany({ where: { blastId: b.id } });
    expect(rows).toHaveLength(6);
    expect(rows.find((x) => x.customerId === ann.id && x.channel === "sms")?.to).toBe("+15135550151");
    expect(rows.find((x) => x.customerId === bo.id && x.channel === "email")?.to).toBe("bo@example.test");
    await expect(B.saveBlast(owner, "bulldog", b.id, draft())).rejects.toThrow(/Only a draft/);
    await expect(B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM)).rejects.toThrow(/already/);
  });

  it("needs a sending address for email blasts", async () => {
    const { owner } = await setup();
    await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "" } });
    const b = await B.saveBlast(owner, "bulldog", null, draft({ method: "email" }));
    await expect(B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM)).rejects.toThrow();
    const t = await B.saveBlast(owner, "bulldog", null, draft({ method: "sms", name: "Text only" }));
    await expect(B.sendBlast(owner, "bulldog", t.id, null, TUESDAY_11AM)).resolves.toMatchObject({ contacts: 3 });
  });
});

describe("sending", () => {
  it("the tick sends each message once, fills keywords, honours opt-outs and finishes the blast", async () => {
    const { owner, mail, quo, ann, cy } = await setup();
    const b = await B.saveBlast(owner, "bulldog", null, draft());
    await B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM);
    expect(await B.runBlasts(TUESDAY_11AM)).toBe(6);
    expect(await B.runBlasts(TUESDAY_11AM)).toBe(0);

    expect(quo.sent.map((s) => s.to).sort()).toEqual(["+15135550151", "+15135550152"]);
    expect(quo.sent.find((s) => s.to === "+15135550151")?.content).toBe("Hi Ann, spring deals at Bulldog Remodel Group. Reply STOP to opt out.");
    const toAnn = mail.sent.find((m) => m.to === "ann@example.test")!;
    expect(toAnn.subject).toBe("Hi Ann");
    expect(toAnn.html).toMatch(/Unsubscribe/);
    expect(toAnn.html).toMatch(/\/o\//);
    expect(mail.sent.some((m) => m.to === "cy@example.test")).toBe(false);

    const rows = await db.blastRecipient.findMany({ where: { blastId: b.id } });
    expect(rows.filter((r) => r.status === "sent")).toHaveLength(4);
    expect(rows.find((r) => r.customerId === cy.id && r.channel === "email")).toMatchObject({ status: "skipped", note: "the contact opted out of blasts" });
    expect((await db.blast.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("sent");

    const logged = await db.outboundMessage.findMany({ where: { kind: "blast", recordId: b.id } });
    expect(logged).toHaveLength(4);
    expect(logged.every((m) => m.customerId)).toBe(true);
    expect(await db.activity.count({ where: { type: "blast_sent", customerId: ann.id } })).toBe(2);

    // Opened: the image loads once.
    const email = logged.find((m) => m.channel === "email" && m.customerId === ann.id)!;
    await markOpened(email.id);
    const view = await B.getBlast(owner, "bulldog", b.id);
    expect(view.counts).toMatchObject({ total: 6, sent: 4, skipped: 2, failed: 0, pending: 0, opened: 1 });
    expect(view.recipients.find((r) => r.messageId === email.id)?.opened).toBe(true);
    const list = await B.listBlasts(owner, "bulldog");
    expect(list.blasts[0]).toMatchObject({ sent: 4, skipped: 2, opened: 1 });
  });

  it("re-checks opt-outs when sending and skips contacts outside test mode", async () => {
    const { owner, mail, bo } = await setup();
    await db.company.update({ where: { id: "bulldog" }, data: { testEmails: ["ann@example.test"] } });
    const b = await B.saveBlast(owner, "bulldog", null, draft({ method: "email" }));
    await B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM);
    await db.customer.update({ where: { id: bo.id }, data: { emailOptOut: true } });
    await B.runBlasts(TUESDAY_11AM);
    expect(mail.sent.map((m) => m.to)).toEqual(["ann@example.test"]);
    const rows = await db.blastRecipient.findMany({ where: { blastId: b.id }, include: { customer: true } });
    expect(rows.find((r) => r.customerId === bo.id)?.status).toBe("skipped");
    expect(rows.find((r) => r.customer.name === "Cy Cole")?.status).toBe("skipped");
  });

  it("texts wait for texting hours; emails go on Sunday", async () => {
    const { owner, mail, quo } = await setup();
    const b = await B.saveBlast(owner, "bulldog", null, draft());
    await B.sendBlast(owner, "bulldog", b.id, null, SUNDAY_11AM);
    await B.runBlasts(SUNDAY_11AM);
    expect(quo.sent).toHaveLength(0);
    expect(mail.sent).toHaveLength(2);
    expect((await db.blast.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("sending");
    await B.runBlasts(new Date("2031-05-05T14:00:00Z"));
    expect(quo.sent).toHaveLength(2);
    expect((await db.blast.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("sent");
  });

  it("a scheduled blast waits for its time; cancelling skips what has not gone", async () => {
    const { owner, mail } = await setup();
    const b = await B.saveBlast(owner, "bulldog", null, draft({ method: "email" }));
    const at = new Date(TUESDAY_11AM.getTime() + 3_600_000);
    await B.sendBlast(owner, "bulldog", b.id, at, TUESDAY_11AM);
    expect(await B.runBlasts(TUESDAY_11AM)).toBe(0);
    expect((await db.blast.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("scheduled");
    await B.cancelBlast(owner, "bulldog", b.id);
    await B.runBlasts(at);
    expect(mail.sent).toHaveLength(0);
    const rows = await db.blastRecipient.findMany({ where: { blastId: b.id } });
    expect(rows.every((r) => r.status === "skipped")).toBe(true);
    expect(rows[0]?.note).toBe("Blast cancelled");
    await expect(B.cancelBlast(owner, "bulldog", b.id)).rejects.toThrow(/Only a scheduled/);

    const copy = await B.duplicateBlast(owner, "bulldog", b.id);
    expect(copy).toMatchObject({ status: "draft", name: "Spring newsletter (copy)", method: "email" });
    await B.deleteBlast(owner, "bulldog", b.id);
    expect(await db.blast.count({ where: { id: b.id } })).toBe(0);
  });

  it("sent blasts can't be deleted; a test goes only to the owner", async () => {
    const { owner, mail } = await setup();
    const b = await B.saveBlast(owner, "bulldog", null, draft({ method: "email" }));
    expect(await B.sendTestBlast(owner, "bulldog", b.id, { email: "ann@example.test" })).toBe("Test sent: email to ann@example.test");
    expect(mail.sent[0]).toMatchObject({ to: "ann@example.test", subject: "[Test] Hi Jordan" });
    await B.sendBlast(owner, "bulldog", b.id, null, TUESDAY_11AM);
    await B.runBlasts(TUESDAY_11AM);
    await expect(B.deleteBlast(owner, "bulldog", b.id)).rejects.toThrow(/draft or a cancelled/);
  });
});
