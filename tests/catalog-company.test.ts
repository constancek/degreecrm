import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { bulkCatalog, catalogCategories, catalogRows, duplicateCatalogItem, parseCatalogFilter, renameCategory } from "@/lib/services/catalog";
import { remitTo, saveCompanyInfo, type CompanyInfoInput } from "@/lib/services/company-info";
import { saveCatalogItem, type CatalogInput } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
let before: Awaited<ReturnType<typeof load>>;
const load = () => db.company.findUnique({ where: { id: "bulldog" } });
beforeAll(async () => {
  before = await load();
});
// The company rows outlive resetDb: put Bulldog back as it was.
afterAll(async () => {
  const c = before;
  if (c) {
    const { name, shortName, legalName, phone, address, quoteTaxBps } = c;
    await db.company.update({ where: { id: "bulldog" }, data: { name, shortName, legalName, phone, address, quoteTaxBps, businessType: "", licenseNumber: "", taxRegNumber: "", showTaxReg: false, billingName: "", billingAddress: "" } });
  }
  await db.$disconnect();
});

const C = "bulldog";
const item = (name: string, v: Partial<CatalogInput> = {}): CatalogInput => ({ name, description: "", unit: "ea", unitCents: 1000, taxable: true, active: true, ...v });

describe("products and services", () => {
  it("filters, sorts, changes several at once, duplicates, renames and joins categories", async () => {
    const office = await makeUser("office", "sue@x.test", [C]);
    await saveCatalogItem(office, C, null, item("Tile", { category: "Bath", sku: "T-1", kind: "product", unitCents: 500 }));
    await saveCatalogItem(office, C, null, item("Vanity", { category: "bath", kind: "product", unitCents: 90_000 }));
    await saveCatalogItem(office, C, null, item("Demo", { category: "Labor", taxable: false }));
    await saveCatalogItem(office, C, null, item("Haul away"));
    // Same category, whatever the capitals.
    expect(await catalogCategories(office, C)).toEqual([{ name: "Bath", count: 2 }, { name: "Labor", count: 1 }]);
    await expect(saveCatalogItem(office, C, null, item("Other tile", { sku: "t-1" }))).rejects.toThrow(/"Tile" already has that SKU/);

    const names = async (sp: Record<string, string>) => (await catalogRows(office, C, parseCatalogFilter(sp))).map((r) => r.name);
    expect(await names({})).toEqual(["Demo", "Haul away", "Tile", "Vanity"]);
    expect(await names({ sort: "unitCents", dir: "desc" })).toEqual(["Vanity", "Demo", "Haul away", "Tile"]);
    expect(await names({ category: "Bath", q: "t-1" })).toEqual(["Tile"]);
    expect(await names({ category: "none" })).toEqual(["Haul away"]);
    expect(await names({ taxable: "no" })).toEqual(["Demo"]);

    const ids = (await catalogRows(office, C, parseCatalogFilter({ kind: "service" }))).map((r) => r.id);
    expect(await bulkCatalog(office, C, ids, { kind: "", category: "LABOR", taxable: "no", status: "inactive" })).toBe(2);
    expect(await names({ category: "Labor", status: "inactive", taxable: "no" })).toEqual(["Demo", "Haul away"]);
    await expect(bulkCatalog(office, C, ids, { kind: "", category: null, taxable: "", status: "" })).rejects.toThrow(/Pick something/);
    await expect(bulkCatalog(office, C, [], { kind: "product", category: null, taxable: "", status: "" })).rejects.toThrow(/Tick at least one/);

    const tile = (await catalogRows(office, C, parseCatalogFilter({ q: "Tile" })))[0]!;
    expect(await duplicateCatalogItem(office, C, tile.id)).toMatchObject({ name: "Tile (copy)", sku: "", category: "Bath", unitCents: 500 });
    expect(await renameCategory(office, C, "Bath", "labor")).toBe(3);
    expect(await catalogCategories(office, C)).toEqual([{ name: "Labor", count: 5 }]);
    expect(await renameCategory(office, C, "Labor", "")).toBe(5);

    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(bulkCatalog(degreeOnly, C, ids, { kind: "product", category: null, taxable: "", status: "" })).rejects.toThrow(/access/);
  });
});

describe("company information", () => {
  const info: CompanyInfoInput = { name: "Bulldog Test", shortName: "Bulldog", legalName: "Bulldog Test LLC", businessType: "General Contractor", licenseNumber: "L-1", phone: "(513) 555-0100", quoteTaxBps: 675, taxRegNumber: "TR-9", showTaxReg: true, address: " 1 Main St \n\nCincinnati, OH", billingSame: false, billingName: "Billing Co", billingAddress: "PO Box 1" };
  it("saves, checks the fields, and says where checks go", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await saveCompanyInfo(owner, C, info);
    const c = await db.company.findUniqueOrThrow({ where: { id: C } });
    expect(c).toMatchObject({ phone: "+15135550100", address: "1 Main St\nCincinnati, OH", quoteTaxBps: 675, showTaxReg: true, licenseNumber: "L-1" });
    expect(remitTo(c)).toEqual({ name: "Billing Co", address: "PO Box 1" });
    await saveCompanyInfo(owner, C, { ...info, billingSame: true });
    expect(remitTo(await db.company.findUniqueOrThrow({ where: { id: C } }))).toEqual({ name: "Bulldog Test LLC", address: "1 Main St\nCincinnati, OH" });
    await expect(saveCompanyInfo(owner, C, { ...info, phone: "123" })).rejects.toThrow(/phone number/);
    await expect(saveCompanyInfo(owner, C, { ...info, taxRegNumber: "" })).rejects.toThrow(/tax registration number/);
    await expect(saveCompanyInfo(owner, C, { ...info, billingAddress: "" })).rejects.toThrow(/billing address/);
    await expect(saveCompanyInfo(owner, C, { ...info, shortName: "degree" })).rejects.toThrow(/short name/);
    await expect(saveCompanyInfo(await makeUser("office", "s@x.test", [C]), C, info)).rejects.toThrow(/owner/);
    await expect(saveCompanyInfo(owner, "degree", info)).rejects.toThrow(/Bulldog/);
  });
});
