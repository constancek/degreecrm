import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { proposalBrand } from "@/lib/company-look";
import { createDeal } from "@/lib/services/deals";
import {
  addCompanyDocument,
  brandImageFile,
  companyDocumentFile,
  companyDocumentForStaff,
  companyLook,
  deleteCompanyDocument,
  listCompanyDocuments,
  removeBrandImage,
  saveBrandImage,
  saveBrandLinks,
  saveDocStyle,
  saveProposalPage,
} from "@/lib/services/company-look";
import { acceptQuote, clientQuote, countersignQuote, countersigners, createDealQuote, getQuote, markQuoteSent, saveQuoteItem, saveQuoteSettings } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeAll(() => setBlobStore(createMemoryBlobStore()));
beforeEach(resetDb);
afterAll(async () => {
  setBlobStore(null);
  await db.$disconnect();
});

const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const pdf = Buffer.from("%PDF-1.4 test");
const lead = { title: "Hall bath", customerName: "Pat Sample", customerPhone: "(513) 555-0177", customerEmail: "", street: "9 Test Ln", city: "Mason", state: "OH", zip: "45040", source: "Google", stage: "estimate_scheduled" as const, valueCents: 0, notes: "" };
const sig = { name: "Pat Sample", termsAccepted: true as const, esignConsent: true as const, signature: { type: "typed" as const, text: "Pat Sample" } };
const item = { name: "Vanity", description: "", qty: 1, unit: "ea", unitCents: 100_000, taxable: true, optional: false, textOnly: false, packageId: null };

async function sentQuote(owner: Awaited<ReturnType<typeof makeUser>>) {
  const deal = await createDeal(owner, "bulldog", lead);
  const q = await createDealQuote(owner, deal.id);
  await saveQuoteItem(owner, q.id, null, item);
  await markQuoteSent(owner, q.id);
  return getQuote(owner, q.id);
}

describe("PDF options and brand links", () => {
  it("only the owner changes them; bad values fall back, links must be https", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    await expect(saveDocStyle(office, "bulldog", {})).rejects.toThrow(/owner/);
    await saveDocStyle(owner, "bulldog", { font: "georgia", logoSize: "large", footerSize: "small", quote: { columns: { note: true, qty: true, price: false, subtotal: true, tax: false }, signatureLine: false, links: true }, invoice: { columns: { note: false, qty: true, price: true, subtotal: true, tax: true }, payLink: true, links: false, openInvoices: true } });
    const look = await companyLook("bulldog");
    expect(look.docStyle).toMatchObject({ font: "georgia", logoSize: "large", quote: { signatureLine: false, columns: { price: false, tax: false } }, invoice: { openInvoices: true, columns: { note: false } } });

    await expect(saveBrandLinks(owner, "bulldog", { website: "http://insecure.example", reviewUrl: "", socials: { facebook: "", instagram: "", linkedin: "", x: "" } })).rejects.toThrow(/https/);
    await saveBrandLinks(owner, "bulldog", { website: "https://bulldog.example", reviewUrl: "https://g.page/r/test", socials: { facebook: "https://facebook.com/bulldog", instagram: "", linkedin: "", x: "" } });
    const after = await companyLook("bulldog");
    expect(after).toMatchObject({ website: "https://bulldog.example", reviewUrl: "https://g.page/r/test", socials: { facebook: "https://facebook.com/bulldog", instagram: "" } });
  });
});

describe("proposal page settings", () => {
  it("saves order, trust builders, about and starting switches; new proposals start with them", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const trust = [
      { icon: "award", title: "Licensed", description: "Fully licensed and insured" },
      { icon: "star", title: "5-star", description: "Rated by neighbors" },
      { icon: "clock", title: "On time", description: "We show up" },
    ];
    await expect(saveProposalPage(owner, "bulldog", { trust: [{ icon: "award", title: "Half done", description: "" }] })).rejects.toThrow(/trust builder/);
    await expect(saveProposalPage(owner, "bulldog", { about: { on: true, heading: "About", body: "" } })).rejects.toThrow(/About us/);
    await saveProposalPage(owner, "bulldog", {
      order: ["video", "packages"],
      trust,
      about: { on: true, heading: "Who we are", body: "Family owned since 2009." },
      proof: { projects: "500+", years: "15", rating: "4.9" },
      defaults: { allowReject: true, allowChanges: true, countersign: true, showSchedule: true },
    });
    const look = await companyLook("bulldog");
    expect(look.page.order.slice(0, 2)).toEqual(["video", "packages"]);
    const brand = proposalBrand(look, null, [], (id) => `/x/${id}`);
    expect(brand.trust?.map((t) => t.title)).toEqual(["Licensed", "5-star", "On time"]);
    expect(brand.about).toEqual({ heading: "Who we are", body: "Family owned since 2009." });
    expect(brand.proof).toEqual({ projects: "500+", years: "15", rating: "4.9" });

    const q = await sentQuote(owner);
    expect(q).toMatchObject({ allowReject: true, allowChanges: true, countersign: true, showSchedule: true, hideTotal: false });
  });

  it("stores the banner and About pictures (images only) and replaces the old file", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await expect(saveBrandImage(owner, "bulldog", "hero", { body: pdf, contentType: "application/pdf" })).rejects.toThrow(/PNG, JPEG or WebP/);
    await saveBrandImage(owner, "bulldog", "hero", { body: png, contentType: "image/png" });
    const first = (await db.company.findUniqueOrThrow({ where: { id: "bulldog" } })).heroPath!;
    await saveBrandImage(owner, "bulldog", "hero", { body: png, contentType: "image/png" });
    const c = await db.company.findUniqueOrThrow({ where: { id: "bulldog" } });
    expect(c.heroPath).not.toBe(first);
    expect((await companyLook("bulldog")).hero).toMatch(/^\/brand\/image\?company=bulldog&kind=hero&v=\d+$/);
    expect((await brandImageFile("bulldog", "hero"))?.contentType).toBe("image/png");
    expect(await brandImageFile("bulldog", "about")).toBeNull();
    await removeBrandImage(owner, "bulldog", "hero");
    expect(await brandImageFile("bulldog", "hero")).toBeNull();
  });
});

describe("company documents", () => {
  it("owner adds PDFs and pictures; customers of the same company and its staff can open them", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const bulldogOffice = await makeUser("office", "b@x.test", ["bulldog"]);
    const degreeOffice = await makeUser("office", "d@x.test", ["degree"]);
    await expect(addCompanyDocument(bulldogOffice, "bulldog", { category: "insurance", name: "COI" }, { body: pdf, contentType: "application/pdf" })).rejects.toThrow(/owner/);
    await expect(addCompanyDocument(owner, "bulldog", { category: "insurance", name: "COI" }, { body: Buffer.from("x"), contentType: "text/plain" })).rejects.toThrow(/PDF/);
    const d = await addCompanyDocument(owner, "bulldog", { category: "insurance", name: "Certificate of insurance" }, { body: pdf, contentType: "application/pdf" });
    expect(await listCompanyDocuments("bulldog")).toHaveLength(1);
    expect((await companyDocumentFile(d.id, "bulldog"))?.name).toBe("Certificate of insurance");
    expect(await companyDocumentFile(d.id, "degree")).toBeNull(); // another company's link can't open it
    expect(await companyDocumentForStaff(bulldogOffice, d.id)).not.toBeNull();
    expect(await companyDocumentForStaff(degreeOffice, d.id)).toBeNull();
    await deleteCompanyDocument(owner, d.id);
    expect(await listCompanyDocuments("bulldog")).toHaveLength(0);
  });
});

describe("countersign and video", () => {
  it("the chosen person countersigns after the customer approves", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    const other = await makeUser("office", "c@x.test", ["bulldog"]);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    const q = await sentQuote(owner);
    expect((await countersigners(owner, "bulldog")).map((p) => p.id)).toEqual(expect.arrayContaining([owner.id, office.id, other.id]));
    expect((await countersigners(owner, "bulldog")).map((p) => p.id)).not.toContain(degreeOnly.id);

    const base = { depositBps: 5000, taxRateBps: 0, milestones: [], flags: { countersign: true } };
    await expect(saveQuoteSettings(owner, q.id, { ...base, countersignUserId: degreeOnly.id })).rejects.toThrow(/works in this company/);
    await expect(saveQuoteSettings(owner, q.id, { ...base, videoUrl: "not a link" })).rejects.toThrow(/https/);
    await saveQuoteSettings(owner, q.id, { ...base, countersignUserId: office.id, videoUrl: "https://youtu.be/dQw4w9WgXcQ" });

    await expect(countersignQuote(office, q.id)).rejects.toThrow(/hasn't approved/);
    await acceptQuote(q.token, sig, { ip: null, userAgent: null });
    await expect(countersignQuote(other, q.id)).rejects.toThrow(/countersigns this proposal/);
    await countersignQuote(office, q.id);
    await expect(countersignQuote(office, q.id)).rejects.toThrow(/already countersigned/);

    const after = await getQuote(owner, q.id);
    const view = clientQuote(after);
    expect(view.countersign?.name).toBe(office.name);
    expect(view.countersign?.at).toBeTruthy();
    expect(view.videoUrl).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(await db.activity.count({ where: { quoteId: q.id, type: "quote_countersigned" } })).toBe(1);
  });
});
