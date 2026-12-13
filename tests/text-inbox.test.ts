// The shared text inbox: conversations, unread counts, replies, access.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { createLead } from "@/lib/services/leads";
import { handleInbound } from "@/lib/services/messages";
import { conversation, listConversations, markTextsRead, replyToCustomer, unreadTexts } from "@/lib/services/text-inbox";
import { makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
  setQuoClient(createMockQuoClient());
});
afterAll(async () => {
  setQuoClient(null);
  await db.$disconnect();
});

const past = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const person = (name: string, phone: string) => db.customer.create({ data: { name, phone, textsReadAt: past(60) } });

it("counts unread per customer, and reading clears only what was on the screen", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const pat = await person("Pat", "+15135550142");
  const lee = await person("Lee", "+15135550143");
  await db.message.create({ data: { customerId: lee.id, direction: "out", body: "See you at 9", status: "sent", createdAt: past(50) } });
  await handleInbound({ quoId: "a", from: pat.phone!, body: "Is 100% of it done?" });
  expect(await unreadTexts(owner)).toBe(1);
  const rows = await listConversations(owner);
  expect(rows.map((r) => [r.name, r.unread, r.direction])).toEqual([["Pat", 1, "in"], ["Lee", 0, "out"]]);
  // Raw SQL has to give the same instant as everything else.
  const { messages } = await conversation(owner, pat.id);
  expect(rows[0]!.createdAt.toISOString()).toBe(messages[0]!.at);

  expect((await listConversations(owner, { q: "0%" })).map((r) => r.name)).toEqual(["Pat"]);
  expect((await listConversations(owner, { q: "lee" })).map((r) => r.name)).toEqual(["Lee"]);
  expect(await listConversations(owner, { q: "%%%" })).toEqual([]);

  await new Promise((r) => setTimeout(r, 5));
  await handleInbound({ quoId: "b", from: pat.phone!, body: "Hello?" });
  await markTextsRead(owner, pat.id, new Date(messages[0]!.at));
  expect((await listConversations(owner, { unread: true })).map((r) => [r.body, r.unread])).toEqual([["Hello?", 1]]);
  await markTextsRead(owner, pat.id, new Date((await conversation(owner, pat.id)).messages.at(-1)!.at));
  // An older screen can't turn it unread again.
  await markTextsRead(owner, pat.id, new Date(messages[0]!.at));
  expect(await unreadTexts(owner)).toBe(0);
});

it("files a reply under the latest lead and respects STOP", async () => {
  const office = await makeUser("office", "d@x.test", ["degree"]);
  const pat = await person("Pat", "+15135550142");
  const lead = await createLead(office, { customerId: pat.id, title: "No heat", trade: "hvac" });
  expect(await replyToCustomer(office, pat.id, "On our way")).toMatchObject({ ok: true });
  expect((await conversation(office, pat.id)).messages).toMatchObject([{ body: "On our way", by: "d" }]);
  expect(await db.message.findFirst()).toMatchObject({ leadId: lead.id });
  await handleInbound({ quoId: "c", from: pat.phone!, body: "STOP" });
  expect(await replyToCustomer(office, pat.id, "Hi")).toMatchObject({ ok: false });
});

it("shows a thread's newest 200 texts", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const pat = await person("Pat", "+15135550142");
  await db.message.createMany({ data: Array.from({ length: 205 }, (_, i) => ({ customerId: pat.id, direction: "in", body: String(i), status: "received", createdAt: new Date(Date.now() - (300 - i) * 1000) })) });
  const { messages } = await conversation(owner, pat.id);
  expect([messages.length, messages[0]!.body, messages.at(-1)!.body]).toEqual([200, "5", "204"]);
});

it("is closed to techs and Bulldog's staff", async () => {
  const pat = await person("Pat", "+15135550142");
  for (const who of [await makeUser("tech", "t@x.test"), await makeUser("office", "b@x.test", ["bulldog"])]) {
    expect(await unreadTexts(who)).toBe(0);
    await expect(listConversations(who)).rejects.toThrow("Degree's office");
    await expect(conversation(who, pat.id)).rejects.toThrow("Degree's office");
    await expect(replyToCustomer(who, pat.id, "x")).rejects.toThrow("Degree's office");
  }
});
