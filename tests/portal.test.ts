import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { currentPortal, openPortal, portalByToken, revokePortal } from "@/lib/services/portal";
import { createQuote, saveQuoteItem } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const item = { name: "Cabinets", description: "", qty: 1, unit: "ea", unitCents: 500_000, taxable: false, optional: false, textOnly: false, packageId: null };

describe("customer portal", () => {
  it("one live link per customer; lists only what was sent; can be turned off", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const sam = await db.customer.create({ data: { name: "Sam Sample" } });
    const other = await db.customer.create({ data: { name: "Other Person" } });
    const sent = await createQuote(owner, "bulldog", { customerId: sam.id, title: "Kitchen" });
    await saveQuoteItem(owner, sent.id, null, item);
    await db.quote.update({ where: { id: sent.id }, data: { status: "sent", sentAt: new Date() } });
    await createQuote(owner, "bulldog", { customerId: sam.id, title: "Draft bath" });
    const theirs = await createQuote(owner, "bulldog", { customerId: other.id, title: "Not Sam's" });
    await db.quote.update({ where: { id: theirs.id }, data: { status: "sent" } });

    expect(await currentPortal(owner, sam.id, "bulldog")).toBeNull();
    const p = await openPortal(owner, sam.id, "bulldog");
    expect((await openPortal(owner, sam.id, "bulldog")).token).toBe(p.token);
    expect(p.link).toMatch(/\/portal\/[\w-]+$/);

    const view = await portalByToken(p.token);
    expect(view?.customer.name).toBe("Sam Sample");
    expect(view?.quotes.map((q) => [q.title, q.status, q.totalCents])).toEqual([["Kitchen", "sent", 500_000]]);
    expect(view?.changeOrders).toEqual([]);
    expect(view?.invoices).toEqual([]);
    expect((await db.customerPortal.findUniqueOrThrow({ where: { id: p.id } })).lastViewedAt).not.toBeNull();

    await revokePortal(owner, sam.id, "bulldog");
    expect(await portalByToken(p.token)).toBeNull();
    expect((await openPortal(owner, sam.id, "bulldog")).token).not.toBe(p.token);
    expect(await portalByToken("short")).toBeNull();
  });

  it("is Bulldog only and stays in the company", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const sam = await db.customer.create({ data: { name: "Sam Sample" } });
    await expect(openPortal(owner, sam.id, "degree")).rejects.toThrow(/Bulldog/);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(openPortal(degreeOnly, sam.id, "bulldog")).rejects.toThrow();
  });
});
