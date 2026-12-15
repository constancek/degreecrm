// Phase 6 part 4: Bulldog chat (two-way texting from Bulldog's number): incoming texts routed by the number they were
// sent to, conversations merging replies and automatic texts, unread, replies, STOP / START. Degree's inbox is unchanged.

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import * as C from "@/lib/services/chat";
import { handleQuoEvent } from "@/lib/services/messages";
import { listConversations, unreadTexts } from "@/lib/services/text-inbox";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(() => setQuoClient(null));
afterAll(() => db.$disconnect());

const BULLDOG_NO = "+15135550100";
const DEGREE_NO = "+15135550199";
const received = (from: string, to: string | undefined, text: string, id: string) => ({ type: "message.received", data: { object: { id, from, to: to ? [to] : undefined, text } } });

async function setup() {
  const quo = createMockQuoClient();
  setQuoClient(quo);
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: BULLDOG_NO, testPhones: ["+15135550161"] } });
  const owner = await makeUser("owner", "owner@x.test");
  const office = await makeUser("office", "office@x.test", ["bulldog"]);
  const ann = await db.customer.create({ data: { name: "Ann Able", phone: "+15135550161" } });
  const deal = await db.deal.create({ data: { companyId: "bulldog", customerId: ann.id, title: "Kitchen", stage: "cold", source: "Website" } });
  return { quo, owner, office, ann, deal };
}

describe("incoming texts", () => {
  it("a text to Bulldog's number goes to Bulldog's chat, not Degree's inbox; others still go to Degree", async () => {
    const { owner, office, ann, deal } = await setup();
    await handleQuoEvent(received("+15135550161", BULLDOG_NO, "Can you come Tuesday?", "q1"));
    const m = await db.message.findFirstOrThrow({ where: { quoMessageId: "q1" } });
    expect(m).toMatchObject({ companyId: "bulldog", customerId: ann.id, direction: "in" });
    expect(await listConversations(owner)).toHaveLength(0);
    expect(await unreadTexts(owner)).toBe(0);
    expect(await C.chatUnread(office, "bulldog")).toBe(1);
    const act = await db.activity.findFirstOrThrow({ where: { type: "sms_received", customerId: ann.id } });
    expect(act.dealId).toBe(deal.id);

    await handleQuoEvent(received("+15135550161", DEGREE_NO, "Furnace is loud", "q2"));
    await handleQuoEvent(received("+15135550161", undefined, "No number", "q3"));
    expect((await db.message.findFirstOrThrow({ where: { quoMessageId: "q2" } })).companyId).toBeNull();
    expect((await db.message.findFirstOrThrow({ where: { quoMessageId: "q3" } })).companyId).toBeNull();
    expect(await listConversations(owner)).toHaveLength(1);

    // Same delivery twice is kept once; unknown numbers are ignored.
    await handleQuoEvent(received("+15135550161", BULLDOG_NO, "Can you come Tuesday?", "q1"));
    await handleQuoEvent(received("+15135550999", BULLDOG_NO, "Who is this", "q4"));
    expect(await db.message.count({ where: { companyId: "bulldog" } })).toBe(1);
  });

  it("STOP to Bulldog opts the contact out of texts; START brings them back", async () => {
    const { ann } = await setup();
    await handleQuoEvent(received("+15135550161", BULLDOG_NO, "STOP", "s1"));
    expect((await db.customer.findUniqueOrThrow({ where: { id: ann.id } })).smsOptOut).toBe(true);
    await handleQuoEvent(received("+15135550161", BULLDOG_NO, "start", "s2"));
    expect((await db.customer.findUniqueOrThrow({ where: { id: ann.id } })).smsOptOut).toBe(false);
  });
});

describe("conversations", () => {
  it("lists replies and automatic texts together, newest first, with unread until opened", async () => {
    const { office, ann } = await setup();
    const bo = await db.customer.create({ data: { name: "Bo Baker", phone: "+15135550162" } });
    await db.outboundMessage.create({ data: { companyId: "bulldog", kind: "drip", recordId: "x", customerId: bo.id, channel: "sms", to: "+15135550162", body: "Hi Bo, checking in.", status: "sent", sentAt: new Date("2026-01-05T15:00:00Z"), sendAt: new Date("2026-01-05T15:00:00Z") } });
    await db.outboundMessage.create({ data: { companyId: "bulldog", kind: "drip", recordId: "x", customerId: bo.id, channel: "email", to: "bo@x.test", body: "email, not shown", status: "sent", sendAt: new Date() } });
    await db.outboundMessage.create({ data: { companyId: "bulldog", kind: "drip", recordId: "x", customerId: bo.id, channel: "sms", to: "+15135550162", body: "scheduled, not shown", status: "scheduled", sendAt: new Date() } });
    await handleQuoEvent(received("+15135550161", BULLDOG_NO, "Hello?", "q1"));

    const list = await C.chatConversations(office, "bulldog");
    expect(list.map((c) => [c.name, c.body, c.unread])).toEqual([
      ["Ann Able", "Hello?", 1],
      ["Bo Baker", "Hi Bo, checking in.", 0],
    ]);
    expect((await C.chatConversations(office, "bulldog", { unread: true })).map((c) => c.name)).toEqual(["Ann Able"]);
    expect((await C.chatConversations(office, "bulldog", { q: "checking" })).map((c) => c.name)).toEqual(["Bo Baker"]);

    const t = await C.chatThread(office, "bulldog", bo.id);
    expect(t.messages.map((m) => [m.direction, m.body, m.by])).toEqual([["out", "Hi Bo, checking in.", "automatic drip"]]);

    const at = (await C.chatThread(office, "bulldog", ann.id)).messages.at(-1)!.at;
    await C.markChatRead(office, "bulldog", ann.id, new Date(at));
    expect(await C.chatUnread(office, "bulldog")).toBe(0);
    expect((await C.chatConversations(office, "bulldog"))[0]?.unread).toBe(0);
  });

  it("replies go from Bulldog's number and join the thread; opted-out contacts can't be texted", async () => {
    const { office, ann, quo } = await setup();
    expect(await C.sendChat(office, "bulldog", ann.id, "  On our way  ")).toBe("Sent.");
    expect(quo.sent).toEqual([{ to: "+15135550161", content: "On our way" }]);
    const t = await C.chatThread(office, "bulldog", ann.id);
    expect(t.messages.map((m) => [m.direction, m.body, m.by])).toEqual([["out", "On our way", "office"]]);
    expect(t.cantText).toBeNull();
    await expect(C.sendChat(office, "bulldog", ann.id, " ")).rejects.toThrow(/Write/);
    await db.customer.update({ where: { id: ann.id }, data: { smsOptOut: true } });
    await expect(C.sendChat(office, "bulldog", ann.id, "hi")).rejects.toThrow(/opted out/);
    expect((await C.chatThread(office, "bulldog", ann.id)).cantText).toMatch(/opted out/);
    // Not in test mode's list: refused like every other Bulldog text.
    const bo = await db.customer.create({ data: { name: "Bo Baker", phone: "+15135550162" } });
    await expect(C.sendChat(office, "bulldog", bo.id, "hi")).rejects.toThrow(/test/i);
  });

  it("only the office of Bulldog", async () => {
    const { ann } = await setup();
    const tech = await makeUser("tech", "tech@x.test");
    const degreeOffice = await makeUser("office", "d@x.test", ["degree"]);
    await expect(C.chatConversations(tech, "bulldog")).rejects.toThrow(/office/);
    await expect(C.chatThread(degreeOffice, "bulldog", ann.id)).rejects.toThrow(/office/);
    const owner = await makeUser("owner", "o2@x.test");
    await expect(C.chatConversations(owner, "degree")).rejects.toThrow(/Bulldog/);
    expect(await C.chatUnread(tech, "bulldog")).toBe(0);
  });
});
