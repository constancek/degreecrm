// Phase 5 part 2: the Sales List (filters, sorting, paging, export, archive/re-open), saved views and filter presets,
// the deal's salesperson, and the same filters on the pipeline board.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { LABEL_COLORS } from "@/lib/job-label-colors";
import { NO_FILTERS, filtersQuery, parseSalesFilters, pickColumns, rangeDays, shortAge, type SalesFilters } from "@/lib/sales-list";
import { createCustomer, updateCustomer } from "@/lib/services/customers";
import { createDeal, dealBoard, getDeal, updateDeal } from "@/lib/services/deals";
import { saveJobLabel, setDealLabel } from "@/lib/services/job-extras";
import { deleteSavedView, filtersFrom, listSavedViews, salesExportRows, salesList, saveView, setDealsArchived } from "@/lib/services/sales-list";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

const deal = (extra: object = {}) => ({ title: "Kitchen", customerName: "Dana Sample", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "Website", stage: "cold" as const, valueCents: 0, notes: "", ...extra });
const F = (over: Partial<SalesFilters> = {}): SalesFilters => ({ ...NO_FILTERS, ...over });

describe("date ranges and helpers", () => {
  it("works out each range from today (Eastern days, inclusive)", () => {
    const t = "2026-12-14"; // a Monday
    expect(rangeDays("today", t)).toEqual({ from: t, to: t });
    expect(rangeDays("yesterday", t)).toEqual({ from: "2026-12-13", to: "2026-12-13" });
    expect(rangeDays("this_week", t)).toEqual({ from: "2026-12-13", to: t });
    expect(rangeDays("last_7", t)).toEqual({ from: "2026-12-08", to: t });
    expect(rangeDays("this_month", t)).toEqual({ from: "2026-12-01", to: t });
    expect(rangeDays("last_30", t)).toEqual({ from: "2026-11-15", to: t });
    expect(rangeDays("last_90", t)).toEqual({ from: "2026-09-16", to: t });
    expect(rangeDays("last_quarter", t)).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(rangeDays("last_quarter", "2026-02-10")).toEqual({ from: "2025-10-01", to: "2025-12-31" });
    expect(rangeDays("last_6_months", "2026-08-31")).toEqual({ from: "2026-02-28", to: "2026-08-31" });
    expect(rangeDays("last_year", t)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(rangeDays("this_year", t)).toEqual({ from: "2026-01-01", to: t });
  });

  it("parses filters and columns from the address, ignoring junk", () => {
    const f = parseSalesFilters({ owner: "u1", created: "last_90", changed: "forever", archived: "1", stage: "warm", q: " pat " });
    expect(f).toEqual(F({ owner: "u1", created: "last_90", archived: true, stage: "warm", q: "pat" }));
    expect(filtersQuery(f)).toBe("q=pat&owner=u1&stage=warm&created=last_90&archived=1");
    expect(pickColumns("deal,nope,amount,deal")).toEqual(["deal", "amount"]);
    expect(pickColumns("", ["deal"])).toEqual(["deal"]);
    const now = new Date("2026-12-14T12:00:00Z");
    expect(shortAge(new Date("2026-12-14T08:00:00Z"), now)).toBe("today");
    expect(shortAge(new Date("2026-12-04T12:00:00Z"), now)).toBe("10d");
    expect(shortAge(new Date("2026-10-01T12:00:00Z"), now)).toBe("2mo");
  });
});

describe("salesperson", () => {
  it("a new deal takes the contact's salesperson, else whoever made it; it can be changed or cleared", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seller = await makeUser("office", "seller@x.test", ["bulldog"]);
    const degreeOnly = await makeUser("office", "deg@x.test", ["degree"]);
    const a = await createDeal(seller, "bulldog", deal());
    expect(a.ownerId).toBe(seller.id);
    const c = await createCustomer(owner, { name: "Lee Owned", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
    await updateCustomer(owner, c.id, { name: "Lee Owned", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "", ownerId: seller.id });
    const b = await createDeal(owner, "bulldog", deal(), { customerId: c.id });
    expect(b.ownerId).toBe(seller.id);
    await updateDeal(owner, a.id, { title: "Kitchen", source: "", valueCents: 0, notes: "", ownerId: owner.id });
    expect((await getDeal(owner, a.id)).owner?.name).toBe("owner");
    await expect(updateDeal(owner, a.id, { title: "Kitchen", source: "", valueCents: 0, notes: "", ownerId: degreeOnly.id })).rejects.toThrow("Pick a salesperson");
    await updateDeal(owner, a.id, { title: "Kitchen", source: "", valueCents: 0, notes: "" });
    expect((await getDeal(owner, a.id)).ownerId).toBe(owner.id); // left out = unchanged
    await updateDeal(owner, a.id, { title: "Kitchen", source: "", valueCents: 0, notes: "", ownerId: "" });
    expect((await getDeal(owner, a.id)).ownerId).toBeNull();
  });
});

describe("Sales List", () => {
  async function setup() {
    const owner = await makeUser("owner", "owner@x.test");
    const seller = await makeUser("office", "seller@x.test", ["bulldog"]);
    const a = await createDeal(seller, "bulldog", deal({ title: "Attic", customerName: "Amy A", source: "Google", valueCents: 500_00 }));
    const b = await createDeal(owner, "bulldog", deal({ title: "Basement", customerName: "Ben B", source: "Thumbtack", stage: "warm", valueCents: 1500_00 }));
    const c = await createDeal(owner, "bulldog", deal({ title: "Closet", customerName: "Cat C", source: "google", valueCents: 100_00 }));
    await saveJobLabel(owner, "bulldog", null, { name: "Hot", color: LABEL_COLORS[0] });
    const hot = (await db.jobLabel.findFirstOrThrow({ where: { name: "Hot" } })).id;
    await setDealLabel(owner, b.id, hot, true);
    // An old deal: created and last changed 100 days ago.
    const old = new Date(Date.now() - 100 * 86_400_000);
    await db.$executeRaw`UPDATE "Deal" SET "createdAt" = ${old}, "updatedAt" = ${old} WHERE id = ${c.id}`;
    return { owner, seller, a, b, c, hot };
  }

  it("filters by salesperson, label, stage, source, dates, search and archive", async () => {
    const { owner, seller, a, b, c, hot } = await setup();
    const titles = async (f: SalesFilters) => (await salesList(owner, "bulldog", f, { sort: "deal" })).rows.map((r) => r.title);
    expect(await titles(F())).toEqual(["Attic", "Basement", "Closet"]);
    expect(await titles(F({ owner: seller.id }))).toEqual(["Attic"]);
    expect(await titles(F({ label: hot }))).toEqual(["Basement"]);
    expect(await titles(F({ stage: "warm" }))).toEqual(["Basement"]);
    expect(await titles(F({ source: "Google" }))).toEqual(["Attic", "Closet"]);
    expect(await titles(F({ created: "last_90" }))).toEqual(["Attic", "Basement"]);
    expect(await titles(F({ changed: "last_year" }))).toEqual([]);
    expect(await titles(F({ q: "ben" }))).toEqual(["Basement"]);

    expect(await setDealsArchived(owner, "bulldog", [a.id], true)).toBe(1);
    expect(await titles(F())).toEqual(["Basement", "Closet"]);
    const withArchived = await salesList(owner, "bulldog", F({ archived: true }), { sort: "deal" });
    expect(withArchived.rows.map((r) => [r.title, r.status])).toEqual([["Attic", "Archived"], ["Basement", "Open"], ["Closet", "Open"]]);
    // Archived deals leave the board too; re-open brings them back.
    expect((await dealBoard(owner, "bulldog")).map((d) => d.title).sort()).toEqual(["Basement", "Closet"]);
    await setDealsArchived(owner, "bulldog", [a.id], false);
    expect((await dealBoard(owner, "bulldog", null, F({ source: "google" }))).map((d) => d.title).sort()).toEqual(["Attic", "Closet"]);
    void b;
    void c;
  });

  it("sorts, pages and totals; exports the chosen columns or the ticked deals", async () => {
    const { owner, a } = await setup();
    const page1 = await salesList(owner, "bulldog", F(), { sort: "amount", dir: "desc", per: 2 });
    expect(page1).toMatchObject({ total: 3, totalCents: 2100_00, page: 1, pages: 2 });
    expect(page1.rows.map((r) => r.title)).toEqual(["Basement", "Attic"]);
    const page2 = await salesList(owner, "bulldog", F(), { sort: "amount", dir: "desc", per: 2, page: 9 });
    expect(page2.page).toBe(2);
    expect(page2.rows.map((r) => r.title)).toEqual(["Closet"]);
    expect((await salesList(owner, "bulldog", F(), { sort: "owner" })).rows[0]!.owner).toBe("owner");

    const all = await salesExportRows(owner, "bulldog", F(), ["deal", "stage", "amount", "owner"]);
    expect(all[0]).toEqual(["Deal name", "Deal stage", "Deal amount", "Salesperson"]);
    expect(all).toHaveLength(4);
    expect(all).toContainEqual(["Basement", "Warm Leads", "1500.00", "owner"]);
    await setDealsArchived(owner, "bulldog", [a.id], true);
    expect(await salesExportRows(owner, "bulldog", F(), ["deal"], [a.id])).toEqual([["Deal name"], ["Attic"]]); // ticked, even archived
  });

  it("keeps each person's saved column views and filter presets", async () => {
    const { owner, seller } = await setup();
    const v = await saveView(owner, "bulldog", "sales_columns", "Mine", { columns: ["deal", "bogus", "amount"] });
    expect(v.data).toEqual({ columns: ["deal", "amount"] });
    await saveView(owner, "bulldog", "sales_columns", "Mine", { columns: ["stage"] }); // same name replaces
    expect((await listSavedViews(owner, "bulldog", "sales_columns")).map((x) => [x.name, x.data])).toEqual([["Mine", { columns: ["stage"] }]]);
    await expect(saveView(owner, "bulldog", "sales_columns", "Minimal", { columns: ["deal"] })).rejects.toThrow("built-in");
    await expect(saveView(owner, "bulldog", "sales_columns", "Empty", { columns: [] })).rejects.toThrow("at least one column");

    const p = await saveView(owner, "bulldog", "sales_filters", "My Google", { source: "Google", owner: seller.id, created: "last_90", junk: "x" });
    expect(p.data).toEqual(F({ source: "Google", owner: seller.id, created: "last_90" }));
    await expect(saveView(owner, "bulldog", "sales_filters", "Nothing", {})).rejects.toThrow("Pick some filters");
    const presets = await listSavedViews(owner, "bulldog", "sales_filters");
    expect(filtersFrom({ preset: p.id, source: "ignored" }, presets).filters.source).toBe("Google");
    expect(filtersFrom({ source: "Thumbtack" }, presets)).toEqual({ filters: F({ source: "Thumbtack" }), preset: "" });
    // Another person sees none of them and can't delete them.
    expect(await listSavedViews(seller, "bulldog", "sales_filters")).toEqual([]);
    await expect(deleteSavedView(seller, p.id)).rejects.toThrow("Not found");
    await deleteSavedView(owner, p.id);
    expect(await listSavedViews(owner, "bulldog", "sales_filters")).toEqual([]);
  });
});
