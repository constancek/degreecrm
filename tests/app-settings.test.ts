// Phase 9 part 3: event types, calendar display, app defaults, incoming-lead people, internal lead sources, staff duties, My profile.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { appSettings } from "@/lib/app-settings";
import { tomorrowAt } from "@/lib/eastern";
import { createMockCalendarClient, setCalendarClient } from "@/lib/integrations/google-calendar";
import * as S from "@/lib/services/app-settings";
import { appointmentCalendar, createAppointment, updateAppointment } from "@/lib/services/appointments";
import * as B from "@/lib/services/booking-forms";
import { syncAppointment, syncPendingBulldog } from "@/lib/services/bulldog-gcal";
import { saveCompanyInfo, type CompanyInfoInput } from "@/lib/services/company-info";
import { createCustomer, listCustomers } from "@/lib/services/customers";
import { createDealEstimate } from "@/lib/services/deals";
import { addDaysYmd, easternMidnight, easternYmd } from "@/lib/services/dispatch";
import { saveLeadSource, setLeadSourceInternal } from "@/lib/services/lead-sources";
import { composeMessage } from "@/lib/services/outbound";
import { calendarViewOf, saveProfile } from "@/lib/services/profile";
import { jobCosting } from "@/lib/services/reports";
import { addStaff, updateStaff } from "@/lib/services/users";
import { makeUser, resetDb } from "./helpers";

const gcal = createMockCalendarClient();
beforeEach(async () => {
  await resetDb();
  gcal.events.clear();
  setCalendarClient(gcal);
});
afterAll(async () => {
  setCalendarClient(null);
  await db.$disconnect();
});

const CO = "bulldog";
const appt = (type: string, over: object = {}) => ({
  type, businessId: "", customerId: "", firstName: "Dana", lastName: "Sample", email: "", phone: "", source: "", dealName: "", ownerId: "", color: "", userId: "", date: "2031-05-06", start: "13:00", end: "14:00",
  street: "", unit: "", city: "", state: "", zip: "", details: "", sendEmail: false, sendSms: false, smsBody: "", ...over,
});
const defaults = (over: Partial<S.DefaultsInput> = {}): S.DefaultsInput => ({ jobStartTime: "", proposalSendTime: "08:00", invoiceSendTime: "08:00", salespersonId: "", projectManagerId: "", payMethods: ["check", "card"], contactTypes: "", estimateConfirm: false, ...over });
const profile = (over: object = {}) => ({ name: "Ann", phone: "", address: "", emailSignature: "", calendarView: "month" as const, googleAppointments: true, googleJobs: true, ...over });
const nextTuesday = () => {
  let d = addDaysYmd(easternYmd(new Date()), 1);
  while (new Date(`${d}T12:00:00Z`).getUTCDay() !== 2) d = addDaysYmd(d, 1);
  return d;
};

describe("event types", () => {
  it("starts with DripJobs' seven and their colours; the owner adds, renames (appointments too), recolours and deletes", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "a@x.test", [CO]);
    const start = await S.appSettingsOf(CO);
    expect(start.eventTypes.map((t) => `${t.name}:${t.color}`)).toEqual(["On-Site Estimate:purple", "Site Visit:mint", "Project Walkthrough:salmon", "Scope Clarification:light_blue", "Punch-Out:orange", "Quality Control:yellow", "Payment Collection:green"]);
    await expect(S.saveEventType(office, CO, null, { name: "Tile Pick", color: "gold" })).rejects.toThrow(/owner/);
    await expect(S.saveEventType(owner, "degree", null, { name: "Tile Pick", color: "gold" })).rejects.toThrow(/Bulldog/);
    await expect(S.saveEventType(owner, CO, null, { name: "site visit", color: "gold" })).rejects.toThrow(/already/);
    await expect(S.saveEventType(owner, CO, null, { name: "Tile Pick", color: "beige" })).rejects.toThrow(/colour/);
    await S.saveEventType(owner, CO, null, { name: "Tile Pick", color: "gold" });

    const made = await createAppointment(office, CO, appt("Tile Pick", { color: "gold" }));
    if (!("id" in made)) throw new Error("conflict");
    await expect(createAppointment(office, CO, appt("Nope", { color: "gold" }))).rejects.toThrow(/event type/);
    await S.saveEventType(owner, CO, "Tile Pick", { name: "Material Pick", color: "teal" });
    expect((await db.appointment.findUniqueOrThrow({ where: { id: made.id } })).type).toBe("Material Pick");
    await S.deleteEventType(owner, CO, "Material Pick");
    const [item] = await appointmentCalendar(office, CO, easternMidnight("2031-05-06"), easternMidnight("2031-05-07"));
    expect(item).toMatchObject({ type: "Material Pick", color: "gold" });
    // The deleted type can stay on it, but it can't move to another missing one, nor become an estimate.
    const same = { color: "gold", userId: "", date: "2031-05-07", start: "13:00", end: "14:00", street: "", unit: "", city: "", state: "", zip: "", details: "" };
    await updateAppointment(office, made.id, { type: "Material Pick", ...same });
    await expect(updateAppointment(office, made.id, { type: "Tile Pick", ...same })).rejects.toThrow(/event type/);
    await expect(updateAppointment(office, made.id, { type: "On-Site Estimate", ...same })).rejects.toThrow(/deal/);

    await expect(S.deleteEventType(owner, CO, "On-Site Estimate")).rejects.toThrow(/can't be deleted/);
    await expect(S.saveEventType(owner, CO, "On-Site Estimate", { name: "Estimate", color: "red" })).rejects.toThrow(/keeps its name/);
    await S.saveEventType(owner, CO, "On-Site Estimate", { name: "On-Site Estimate", color: "red" });
    expect((await S.appSettingsOf(CO)).eventTypes[0]).toEqual({ name: "On-Site Estimate", color: "red" });
  });

  it("two saves at once both stay; broken stored values fall back", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await Promise.all([S.saveEventType(owner, CO, null, { name: "A", color: "red" }), S.saveCalendarDisplay(owner, CO, { showHolidays: false, crewOnBanner: true, totalOnBanner: false }), S.saveEventType(owner, CO, null, { name: "B", color: "red" })]);
    const s = await S.appSettingsOf(CO);
    expect(s).toMatchObject({ showHolidays: false, crewOnBanner: true });
    expect(s.eventTypes.map((t) => t.name)).toEqual(expect.arrayContaining(["A", "B"]));
    expect(appSettings({ payMethods: ["shells"], jobStartTime: "25:00", googleColor: 3 })).toEqual(appSettings(null));
  });
});

describe("app defaults", () => {
  it("booking-form leads get the salesperson, their job the project manager; a contact's own salesperson wins", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const sam = await makeUser("office", "sam@x.test", [CO]);
    const pat = await makeUser("office", "pat@x.test", [CO]);
    const other = await makeUser("office", "d@x.test", ["degree"]);
    await expect(S.saveAppDefaults(owner, CO, defaults({ salespersonId: other.id }))).rejects.toThrow(/works in this company/);
    await S.saveAppDefaults(owner, CO, defaults({ salespersonId: sam.id, projectManagerId: pat.id }));
    const form = await B.createBookingForm(owner, CO, "Default");
    const send = (phone: string, email: string) =>
      B.submitAppointmentRequest(form.slug, { clientId: `client-${phone.replace(/\D/g, "")}`, firstName: "Robin", lastName: "Sample", email, phone, street: "12 Test St", unit: "", city: "Cincinnati", state: "oh", zip: "45202", details: "Redo the hall bath", source: "", preferredDate: nextTuesday(), alternateDate: "", times: ["morning"], answers: {}, smsConsent: true, accepted: true }, { ip: null, photos: [] });
    await send("(513) 555-0130", "r@example.com");
    const deal = await db.deal.findFirstOrThrow({ where: { ownerId: sam.id } });
    const job = await createDealEstimate(owner, deal.id);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).assignedToId).toBe(pat.id);

    await db.customer.create({ data: { name: "Known", phone: "+15135550131", ownerId: pat.id } });
    await send("(513) 555-0131", "k@example.com");
    expect(await db.deal.count({ where: { ownerId: pat.id } })).toBe(1);
    // Someone who left isn't given new leads.
    await db.user.update({ where: { id: sam.id }, data: { active: false } });
    expect((await S.incomingDefaults(CO)).salespersonId).toBeNull();
  });

  it("ways to pay, send times and contact types", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await expect(S.saveAppDefaults(owner, CO, defaults({ payMethods: [] }))).rejects.toThrow(/at least one/);
    await S.saveAppDefaults(owner, CO, defaults({ contactTypes: "Realtor\nrealtor\nBuilder\n", jobStartTime: "08:00", invoiceSendTime: "07:30" }));
    expect(await S.appSettingsOf(CO)).toMatchObject({ payMethods: ["check", "card"], contactTypes: ["realtor"], jobStartTime: "08:00", invoiceSendTime: "07:30" });
    expect(tomorrowAt("07:30", new Date("2031-05-06T15:00:00Z"))).toBe("2031-05-07T07:30");
    const base = { phone: "", email: "", type: "residential" as const, notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" };
    await createCustomer(owner, { ...base, name: "Rae", contactKind: "realtor" });
    await createCustomer(owner, { ...base, name: "Hal" });
    expect((await listCustomers(owner, { companyKind: "remodel", companyId: CO, kind: "realtor" })).map((c) => c.name)).toEqual(["Rae"]);
    expect((await listCustomers(owner, { companyKind: "remodel", companyId: CO, kind: "homeowner" })).map((c) => c.name)).toEqual(["Hal"]);
  });

  it("office-only lead sources aren't offered on booking forms", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const form = await B.createBookingForm(owner, CO, "Default");
    await saveLeadSource(owner, CO, null, "Facebook");
    const hidden = await saveLeadSource(owner, CO, null, "Ads / Spring promo");
    await setLeadSourceInternal(owner, CO, hidden.id, true);
    expect((await B.publicBookingForm(form.slug))!.sources).toEqual(["Facebook"]);
  });

  it("accent colour: refused when white text on it can't be read", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const c = await db.company.findUniqueOrThrow({ where: { id: CO } });
    const v: CompanyInfoInput = { name: c.name, shortName: c.shortName, legalName: c.legalName, businessType: "", licenseNumber: "", phone: "", quoteTaxBps: 0, taxRegNumber: "", showTaxReg: false, address: "", billingSame: true, billingName: "", billingAddress: "" };
    await expect(saveCompanyInfo(owner, CO, { ...v, color: "#ffee88" })).rejects.toThrow(/too light/);
    await saveCompanyInfo(owner, CO, { ...v, color: "#123456" });
    expect((await db.company.findUniqueOrThrow({ where: { id: CO } })).color).toBe("#123456");
    await db.company.update({ where: { id: CO }, data: { color: c.color, phone: c.phone, address: c.address, quoteTaxBps: c.quoteTaxBps } });
  });
});

describe("people", () => {
  it("job costing opens for office staff given it, in their company only; phone and duties are kept", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const u = await addStaff(owner, { name: "Lee", email: "lee@x.test", role: "office", companyIds: [CO], phone: "(513) 555-0179", duties: ["salesperson", "boss"] });
    expect(u).toMatchObject({ phone: "+15135550179", duties: ["salesperson"] });
    const lee = { kind: "user" as const, id: u.id, role: u.role, name: u.name, email: u.email, companyIds: u.companyIds };
    await expect(jobCosting(lee, CO, "2031-05-06")).rejects.toThrow(/Job costing is for/);
    await updateStaff(owner, u.id, { role: "office", companyIds: [CO], active: true, duties: ["job_costing"] });
    expect((await jobCosting(lee, CO, "2031-05-06")).rows).toEqual([]);
    await expect(jobCosting(lee, "degree", "2031-05-06")).rejects.toThrow(/Job costing is for/);
    const { user } = await updateStaff(owner, u.id, { role: "tech", companyIds: [], active: true, duties: ["job_costing"] });
    expect(user).toMatchObject({ duties: [], phone: "+15135550179" });
    await expect(updateStaff(owner, u.id, { role: "tech", companyIds: [], active: true, phone: "12" })).rejects.toThrow(/phone/);
  });

  it("My profile: details, signature on emails I send, default view, and Google switches take the copies away", async () => {
    const ann = await makeUser("office", "ann@x.test", [CO]);
    await expect(saveProfile(ann, profile({ phone: "12" }))).rejects.toThrow(/phone/);
    await saveProfile(ann, profile({ emailSignature: "Ann, Bulldog", calendarView: "3day" }));
    expect(await calendarViewOf(ann)).toBe("3day");
    const owner = await makeUser("owner", "o@x.test");
    const form = await B.createBookingForm(owner, CO, "Default");
    expect((await composeMessage(ann, "booking_link", form.id, "email")).body).toMatch(/\n\nAnn, Bulldog$/);
    expect((await composeMessage(ann, "booking_link", form.id, "sms")).body).not.toContain("Ann, Bulldog");
    expect((await composeMessage(owner, "booking_link", form.id, "email")).body).not.toContain("Ann, Bulldog");

    await db.user.update({ where: { id: ann.id }, data: { googleRefreshToken: encrypt("rt-ann") } });
    const made = await createAppointment(ann, CO, appt("Site Visit", { color: "mint", userId: ann.id }));
    if (!("id" in made)) throw new Error("conflict");
    const row = () => db.appointment.findUniqueOrThrow({ where: { id: made.id } });
    expect((await row()).syncState).toBe("synced");
    expect(gcal.events.size).toBe(1);
    await saveProfile(ann, profile({ googleAppointments: false }));
    expect((await row()).syncState).toBe("pending");
    await db.$executeRaw`UPDATE "Appointment" SET "updatedAt" = "updatedAt" - interval '5 minutes'`;
    await syncPendingBulldog();
    expect(await row()).toMatchObject({ syncState: "skipped", googleEventId: null });
    expect([...gcal.events.values()].filter((e) => (e as { status?: string }).status !== "cancelled")).toHaveLength(0);
    await saveProfile(ann, profile());
    await syncAppointment(made.id);
    expect((await row()).syncState).toBe("synced");
  });
});
