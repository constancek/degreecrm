import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { db } from "@/lib/db";
import { importCustomers, previewCustomerImport } from "@/lib/services/customer-import";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("reads quotes, commas, line breaks and blank rows", () => {
  expect(parseCsv('﻿a,b\r\n"x, ""y""","1\n2"\r\n,\r\n 3 ,')).toEqual([["a", "b"], ['x, "y"', "1\n2"], ["3", ""]]);
  expect(parseCsv("a\rb")).toEqual([["a"], ["b"]]);
});

const FILE = `First Name,Last Name,Company,Mobile Number,Home Number,Email,Street,City,State,Zip,Notes,Tags
Pat,Doe,,,513-555-0142,PAT@x.test,1 Main St,Covington,KY,41011,"Gate code 12, dog",VIP; Landlord
Pat,Doe,,(513) 555-0142,,,2 Oak St,,,,,
,,Oak Cafe,5135550143,,,,,,,,
Lee,Smith,,555-01,,lee(at)x,3 Elm St,,,,,
,,,5135550199,,,,,,,,
Sam,Old,,5135550150,,,,,,,,
`;

describe("customer import", () => {
  it("shows what it will do, then adds people once", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await db.customer.create({ data: { name: "Sam Old", phone: "+15135550150", notes: "keep" } });
    const seen = await previewCustomerImport(owner, FILE);
    expect(seen).toMatchObject({ add: 3, addresses: 3, existing: ["Sam Old"] });
    expect(seen.problems).toEqual(["Row 5: Lee Smith's phone isn't a US number, kept in their notes", "Row 5: Lee Smith's email doesn't look right, kept in their notes", "Row 6: no name, skipped"]);
    expect(await db.customer.count()).toBe(1);

    const both = await Promise.all([importCustomers(owner, FILE), importCustomers(owner, FILE)]);
    expect(both.map((r) => r.add).sort()).toEqual([0, 3]);
    const pat = await db.customer.findFirstOrThrow({ where: { name: "Pat Doe" }, include: { properties: { orderBy: { street: "asc" } } } });
    expect(pat).toMatchObject({ phone: "+15135550142", email: "pat@x.test", notes: "Gate code 12, dog", tags: ["VIP", "Landlord"], type: "residential" });
    expect(pat.properties).toMatchObject([{ street: "1 Main St", city: "Covington", state: "KY", zip: "41011" }, { street: "2 Oak St", city: "Cincinnati", state: "OH", zip: null }]);
    expect(await db.customer.findFirst({ where: { name: "Oak Cafe" } })).toMatchObject({ type: "commercial" });
    expect((await db.customer.findFirstOrThrow({ where: { name: "Lee Smith" } })).notes).toBe("Phone in the imported file: 555-01\nEmail in the imported file: lee(at)x");
    expect((await db.customer.findFirstOrThrow({ where: { name: "Sam Old" } })).notes).toBe("keep");
    expect(await db.outboxEvent.count()).toBe(0);
    expect(await db.message.count()).toBe(0);
  });

  it("refuses files it can't read, and anyone but the owner", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await expect(previewCustomerImport(owner, "")).rejects.toThrow("no customers");
    await expect(previewCustomerImport(owner, "colour,size\nred,2")).rejects.toThrow("name column");
    await expect(previewCustomerImport(owner, `name\n${"x\n".repeat(5001)}`)).rejects.toThrow("Split it");
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(importCustomers(office, FILE)).rejects.toThrow("Only the owner");
  });

  it("adds a big file", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const big = `Name,Phone,Street\n${Array.from({ length: 5000 }, (_, i) => `Person ${i},513${String(2_000_000 + i)},${i} Main St`).join("\n")}`;
    expect((await importCustomers(owner, big)).add).toBe(5000);
    expect(await db.property.count()).toBe(5000);
  });
});
