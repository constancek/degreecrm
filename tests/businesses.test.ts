// Phase 5 part 1: businesses (commercial accounts with contacts) and the fuller contact record (type, source,
// salesperson, more emails/phones, address labels, archive, list filters).

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setPdfRenderer } from "@/lib/pdf";
import { addBusinessContact, businessBalances, businessExportRows, createBusiness, getBusiness, listBusinesses, newBusinessContact, removeBusinessContact, setBusinessesArchived, updateBusiness, type BusinessInput } from "@/lib/services/businesses";
import { addChannel, addAddress, contactSources, createCustomer, customerBalances, getCustomer, labelAddress, listCustomers, removeChannel, setCustomersArchived, updateCustomer, type CustomerInput } from "@/lib/services/customers";
import { createInvoice, markSent, saveInvoice } from "@/lib/services/invoices";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
  setPdfRenderer(async () => Buffer.from("%PDF-test"));
});
afterAll(async () => {
  setPdfRenderer(null);
  await db.$disconnect();
});

const person = (over: Partial<CustomerInput> = {}): CustomerInput => ({ name: "Sam Lee", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "", ...over });
const biz = (over: Partial<BusinessInput> = {}): BusinessInput => ({
  legalName: "Acme Property Holdings LLC",
  dba: "Acme Rentals",
  showDba: true,
  industry: "Property Management",
  email: "office@acme.test",
  phone: "513-555-0110",
  street: "100 Main St",
  unit: "Suite 2",
  city: "Cincinnati",
  state: "oh",
  zip: "45202",
  billingSame: true,
  billStreet: "",
  billUnit: "",
  billCity: "",
  billState: "",
  billZip: "",
  notes: "",
  ...over,
});
const B = { companyKind: "remodel" as const, companyId: "bulldog" };

describe("contact record", () => {
  it("saves type, source, salesperson, website and labels; a form without them leaves them alone", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seller = await makeUser("office", "seller@x.test", ["bulldog"]);
    const c = await createCustomer(owner, person({ contactKind: "builder", leadSource: "Thumbtack", ownerId: seller.id, website: "builder.example.com", fax: "513-555-0000", emailLabel: "Work", phoneLabel: "Mobile", phone: "5135550101" }));
    expect(c).toMatchObject({ contactKind: "builder", leadSource: "Thumbtack", ownerId: seller.id, website: "builder.example.com", emailLabel: "Work", phoneLabel: "Mobile" });
    await updateCustomer(owner, c.id, person({ name: "Sam Lee Jr", phone: "5135550101" }));
    expect(await getCustomer(owner, c.id)).toMatchObject({ name: "Sam Lee Jr", contactKind: "builder", leadSource: "Thumbtack", ownerId: seller.id });
    await updateCustomer(owner, c.id, person({ phone: "5135550101", ownerId: "" }));
    expect((await getCustomer(owner, c.id)).ownerId).toBeNull();
    const tech = await makeUser("tech", "tech@x.test");
    await expect(updateCustomer(owner, c.id, person({ ownerId: tech.id }))).rejects.toThrow("Pick a salesperson");
    await expect(updateCustomer(owner, c.id, person({ website: "not a site" }))).rejects.toThrow("web address");
  });

  it("keeps more emails and phone numbers with labels, refusing repeats and bad ones", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const c = await createCustomer(owner, person({ phone: "5135550102", email: "sam@home.test" }));
    const ch = await addChannel(owner, c.id, { kind: "phone", value: "(513) 555-0199", label: "Work" });
    expect(ch.value).toBe("+15135550199");
    await addChannel(owner, c.id, { kind: "email", value: "Sam@Work.test", label: "Work" });
    await expect(addChannel(owner, c.id, { kind: "phone", value: "513-555-0102", label: "" })).rejects.toThrow("already has");
    await expect(addChannel(owner, c.id, { kind: "email", value: "nope", label: "" })).rejects.toThrow("doesn't look right");
    const got = await getCustomer(owner, c.id);
    expect(got.channels.map((x) => [x.kind, x.value, x.label])).toEqual([["phone", "+15135550199", "Work"], ["email", "sam@work.test", "Work"]]);
    // The list's search finds them by the extra number.
    expect((await listCustomers(owner, { ...B, q: "0199" })).map((r) => r.id)).toEqual([c.id]);
    await removeChannel(owner, ch.id);
    expect((await getCustomer(owner, c.id)).channels).toHaveLength(1);
  });

  it("labels addresses", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const c = await createCustomer(owner, person());
    const p = await addAddress(owner, c.id, { label: "Rental", street: "5 Elm St", unit: "", city: "Mason", state: "OH", zip: "", notes: "" });
    expect(p.label).toBe("Rental");
    await labelAddress(owner, p.id, "Home");
    expect((await getCustomer(owner, c.id)).properties[0]!.label).toBe("Home");
  });

  it("filters the contact list by type, source, salesperson and archive; archive is undone", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seller = await makeUser("office", "seller@x.test", ["bulldog"]);
    const home = await createCustomer(owner, person({ name: "Ann Home", leadSource: "Google" }));
    const corp = await createCustomer(owner, person({ name: "Bo Corp", type: "commercial", ownerId: seller.id }));
    const bld = await createCustomer(owner, person({ name: "Cy Builder", contactKind: "builder", leadSource: "google" }));
    const ids = async (o: Partial<Parameters<typeof listCustomers>[1]>) => (await listCustomers(owner, { ...B, ...o })).map((r) => r.name);
    expect(await ids({ kind: "homeowner" })).toEqual(["Ann Home"]);
    expect(await ids({ kind: "company" })).toEqual(["Bo Corp"]);
    expect(await ids({ kind: "builder" })).toEqual(["Cy Builder"]);
    expect(await ids({ source: "Google" })).toEqual(["Ann Home", "Cy Builder"]);
    expect(await ids({ ownerId: seller.id })).toEqual(["Bo Corp"]);
    expect(await contactSources(owner, "bulldog")).toContain("Google");

    expect(await setCustomersArchived(owner, [home.id, corp.id], true)).toBe(2);
    expect(await ids({})).toEqual(["Cy Builder"]);
    expect(await ids({ archived: true })).toEqual(["Ann Home", "Bo Corp", "Cy Builder"]);
    await setCustomersArchived(owner, [home.id], false);
    expect(await ids({})).toEqual(["Ann Home", "Cy Builder"]);
    void bld;
  });

  it("works out each contact's balance with one company from sent invoices", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const job = await createRemodelJob(owner, "bulldog", { title: "Deck", customerName: "Dee Owes", customerPhone: "5135550103", customerEmail: "", street: "9 Pine", city: "Mason", state: "OH", zip: "", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
    const inv = await createInvoice(owner, job.id);
    await saveInvoice(owner, inv.id, { title: "", issuedOn: "2026-12-01", dueOn: "2026-12-15", taxCents: 0, notes: "", items: [{ description: "Work", qty: 1, unitCents: 25_000 }] }, inv.version);
    expect((await customerBalances(owner, "bulldog", [job.customerId!], "2026-12-14")).get(job.customerId!)).toBeUndefined(); // draft
    await markSent(owner, inv.id);
    expect((await customerBalances(owner, "bulldog", [job.customerId!], "2026-12-14")).get(job.customerId!)).toBe(25_000);
  });
});

describe("businesses", () => {
  it("creates a business with a new primary contact, lists, filters and exports it", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const b = await createBusiness(owner, "bulldog", biz({ contactMode: "new", contactName: "Pam Manager", contactEmail: "pam@acme.test", contactPhone: "5135550120" }));
    expect(b).toMatchObject({ legalName: "Acme Property Holdings LLC", state: "OH", phone: "+15135550110", email: "office@acme.test", createdByName: "owner" });
    const got = await getBusiness(owner, b.id);
    expect(got.primaryContact?.name).toBe("Pam Manager");
    expect(got.contacts.map((c) => c.name)).toEqual(["Pam Manager"]);
    const pam = await getCustomer(owner, got.primaryContactId!);
    expect(pam).toMatchObject({ businessId: b.id, type: "commercial", contactKind: "company" });

    await createBusiness(owner, "bulldog", biz({ legalName: "Zed Clinic", dba: "", industry: "Healthcare Facility" }));
    expect((await listBusinesses(owner, "bulldog")).map((r) => r.legalName)).toEqual(["Acme Property Holdings LLC", "Zed Clinic"]);
    expect((await listBusinesses(owner, "bulldog", { industry: "Healthcare Facility" })).map((r) => r.legalName)).toEqual(["Zed Clinic"]);
    expect((await listBusinesses(owner, "bulldog", { q: "pam" })).map((r) => r.legalName)).toEqual(["Acme Property Holdings LLC"]);
    expect((await listBusinesses(owner, "degree")).length).toBe(0);
    // The contact list shows and finds the business.
    expect((await listCustomers(owner, { ...B, q: "acme" })).map((r) => [r.name, r.business?.dba])).toEqual([["Pam Manager", "Acme Rentals"]]);

    const rows = await businessExportRows(owner, "bulldog", {}, "2026-12-14");
    expect(rows[0]).toEqual(["Business", "DBA", "Industry", "Email", "Phone", "Address", "Billing address", "Primary contact", "Contact phone", "Contact email", "Contacts", "Balance", "Created", "Archived"]);
    expect(rows[1]).toEqual(expect.arrayContaining(["Acme Property Holdings LLC", "Acme Rentals", "100 Main St Suite 2, Cincinnati, OH 45202", "Same as address", "Pam Manager", "+15135550120", "1", "0.00"]));
  });

  it("checks the form: industry from the list, billing street when not the same, contact needs a name", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    await expect(createBusiness(owner, "bulldog", biz({ industry: "Spaceships" }))).rejects.toThrow("industry");
    await expect(createBusiness(owner, "bulldog", biz({ billingSame: false }))).rejects.toThrow("billing street");
    await expect(createBusiness(owner, "bulldog", biz({ contactMode: "new" }))).rejects.toThrow("contact's name");
    await expect(createBusiness(owner, "bulldog", biz({ legalName: " " }))).rejects.toThrow("legal name");
    const b = await createBusiness(owner, "bulldog", biz({ billingSame: false, billStreet: "PO Box 9", billCity: "Mason", billState: "oh", billZip: "45040" }));
    expect(b).toMatchObject({ billingSame: false, billStreet: "PO Box 9", billState: "OH" });
    await updateBusiness(owner, b.id, biz({ billingSame: true, billStreet: "ignored" }));
    expect(await getBusiness(owner, b.id)).toMatchObject({ billingSame: true, billStreet: "", primaryContactId: null });
  });

  it("adds, removes and promotes contacts; the balance adds up its contacts' invoices", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const b = await createBusiness(owner, "bulldog", biz());
    const job = await createRemodelJob(owner, "bulldog", { title: "Unit 4 bath", customerName: "Ray Super", customerPhone: "5135550130", customerEmail: "", street: "100 Main St", city: "Cincinnati", state: "OH", zip: "", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
    await addBusinessContact(owner, b.id, job.customerId!);
    expect((await getBusiness(owner, b.id)).primaryContactId).toBe(job.customerId); // first contact becomes primary
    const amy = await newBusinessContact(owner, b.id, { name: "Amy Accounts", email: "ap@acme.test", phone: "" });
    expect((await getBusiness(owner, b.id)).contacts.map((c) => c.name)).toEqual(["Amy Accounts", "Ray Super"]);

    const inv = await createInvoice(owner, job.id);
    await saveInvoice(owner, inv.id, { title: "", issuedOn: "2026-12-01", dueOn: "2026-12-30", taxCents: 0, notes: "", items: [{ description: "Bath", qty: 1, unitCents: 80_000 }] }, inv.version);
    await markSent(owner, inv.id);
    expect((await businessBalances(owner, "bulldog", [b.id], "2026-12-14")).get(b.id)).toBe(80_000);

    await removeBusinessContact(owner, b.id, job.customerId!);
    const after = await getBusiness(owner, b.id);
    expect(after.primaryContactId).toBeNull();
    expect(after.contacts.map((c) => c.id)).toEqual([amy.id]);
    expect((await getCustomer(owner, job.customerId!)).businessId).toBeNull();
  });

  it("archives in bulk and keeps each company's businesses to its own staff", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const degreeOnly = await makeUser("office", "deg@x.test", ["degree"]);
    const b = await createBusiness(owner, "bulldog", biz());
    expect(await setBusinessesArchived(owner, "bulldog", [b.id], true)).toBe(1);
    expect(await listBusinesses(owner, "bulldog")).toHaveLength(0);
    expect(await listBusinesses(owner, "bulldog", { archived: true })).toHaveLength(1);
    await expect(getBusiness(degreeOnly, b.id)).rejects.toThrow();
    await expect(listBusinesses(degreeOnly, "bulldog")).rejects.toThrow();
    await expect(setBusinessesArchived(owner, "degree", [b.id], false)).rejects.toThrow("Pick at least one");
  });
});
