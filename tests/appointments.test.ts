// Phase 5 part 3: Bulldog appointments (7 event types, colours, assign, address, confirmations) and the calendar.

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DEFAULT_COLOR, EVENT_COLORS, eventChipStyle, isEventColor } from "@/lib/appointment-types";
import { TEMPLATES, fillTemplate } from "@/lib/message-templates";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { appointmentCalendar, createAppointment, customerAppointments, deleteAppointment, getAppointment, updateAppointment, type AppointmentFormInput } from "@/lib/services/appointments";
import { createBusiness } from "@/lib/services/businesses";
import { createCustomer } from "@/lib/services/customers";
import { easternMidnight } from "@/lib/services/dispatch";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(async () => {
  setQuoClient(null);
  setEmailClient(null);
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "", emailFrom: "" } });
});
afterAll(() => db.$disconnect());

const form = (over: Partial<AppointmentFormInput> = {}): AppointmentFormInput => ({
  type: "Site Visit",
  businessId: "",
  customerId: "",
  firstName: "Dana",
  lastName: "Sample",
  email: "dana@example.test",
  phone: "(513) 555-0141",
  source: "",
  dealName: "",
  ownerId: "",
  color: "mint",
  userId: "",
  date: "2031-05-06",
  start: "13:00",
  end: "14:00",
  street: "4 Test Ave",
  unit: "",
  city: "Mason",
  state: "OH",
  zip: "45040",
  details: "Look at the porch",
  sendEmail: false,
  sendSms: false,
  smsBody: "",
  ...over,
});
const may = (d: string) => easternMidnight(d);

describe("event types and colours", () => {
  it("has DripJobs' 22 colours and a usual colour per type", () => {
    expect(EVENT_COLORS).toHaveLength(22);
    expect(EVENT_COLORS.map((c) => c[1]).slice(0, 6)).toEqual(["Purple", "Red", "Salmon", "Orange", "Yellow", "Mint"]);
    expect(DEFAULT_COLOR["On-Site Estimate"]).toBe("purple");
    expect(DEFAULT_COLOR["Site Visit"]).toBe("mint");
    expect(Object.values(DEFAULT_COLOR).every(isEventColor)).toBe(true);
    expect(eventChipStyle("mint").borderLeftColor).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("fills the confirmation keywords", () => {
    const text = fillTemplate(TEMPLATES.appointment_sms.body, { "first-name": "Dana", "appointment-type": "Site Visit", "company-name": "Bulldog", "appointment-date": "Tuesday, May 6", "appointment-time": "1:00 PM", "appointment-location": "4 Test Ave", "salesperson-name": "Sam" });
    expect(text).toBe("Hi, Dana! Your Site Visit with Bulldog is set for Tuesday, May 6 at 1:00 PM, at 4 Test Ave, with Sam. Reply here if you have questions or need to change it.");
  });
});

describe("new appointment", () => {
  it("makes a contact and an appointment on the calendar, with the address and colour", async () => {
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const r = await createAppointment(office, "bulldog", form({ userId: office.id, color: "gold" }));
    if (!("kind" in r)) throw new Error("expected a save");
    expect(r.kind).toBe("appointment");
    const a = await getAppointment(office, r.id);
    expect(a).toMatchObject({ type: "Site Visit", color: "gold", userId: office.id, address: "4 Test Ave, Mason, OH 45040", details: "Look at the porch", createdByName: "office" });
    expect(a.customer.name).toBe("Dana Sample");
    expect(a.start).toEqual(new Date("2031-05-06T17:00:00Z")); // 1 pm Eastern (summer time)
    expect(a.syncState).toBe("skipped"); // no Google connected
    expect(await db.activity.count({ where: { customerId: a.customer.id, type: "appointment_set" } })).toBe(1);

    const cal = await appointmentCalendar(office, "bulldog", may("2031-05-01"), may("2031-06-01"));
    expect(cal.map((x) => [x.kind, x.customerName, x.type, x.color, x.href])).toEqual([["appointment", "Dana Sample", "Site Visit", "gold", `/appointments/${r.id}`]]);
    expect(await appointmentCalendar(office, "bulldog", may("2031-05-01"), may("2031-06-01"), { type: "Punch-Out" })).toEqual([]);
    expect(await appointmentCalendar(office, "bulldog", may("2031-05-01"), may("2031-06-01"), { userId: "someone-else" })).toEqual([]);
  });

  it("On-Site Estimate creates the deal in Estimate Scheduled with the appointment on it", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const pm = await makeUser("office", "pm@x.test", ["bulldog"]);
    const c = await createCustomer(owner, { name: "Pat Doe", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
    const r = await createAppointment(owner, "bulldog", form({ type: "On-Site Estimate", customerId: c.id, firstName: "", lastName: "", dealName: "Deck", source: "Website", ownerId: pm.id, color: "purple", userId: pm.id, street: "" }));
    if (!("kind" in r)) throw new Error("expected a save");
    expect(r.kind).toBe("deal");
    const deal = await db.deal.findUniqueOrThrow({ where: { id: r.id } });
    expect(deal).toMatchObject({ title: "Deck", stage: "estimate_scheduled", source: "Website", ownerId: pm.id, appointmentType: "On-Site Estimate", appointmentUserId: pm.id, appointmentWith: "pm", appointmentColor: "purple", appointmentDetails: "Look at the porch" });
    expect(deal.appointmentEnd!.getTime() - deal.appointmentAt!.getTime()).toBe(3_600_000);
    const mine = await customerAppointments(owner, "bulldog", c.id);
    expect(mine.map((x) => [x.kind, x.type, x.href])).toEqual([["deal", "On-Site Estimate", `/sales/${deal.id}`]]);
  });

  it("checks the contact, the business, the person and the times", async () => {
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const degreeOnly = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(createAppointment(office, "bulldog", form({ firstName: "", lastName: "" }))).rejects.toThrow(/Pick a contact/);
    await expect(createAppointment(office, "bulldog", form({ end: "12:00" }))).rejects.toThrow(/end time/);
    await expect(createAppointment(office, "bulldog", form({ userId: degreeOnly.id }))).rejects.toThrow(/Assign it/);
    await expect(createAppointment(office, "bulldog", form({ color: "chartreuse" }))).rejects.toThrow(/colour/);
    await expect(createAppointment(degreeOnly, "bulldog", form())).rejects.toThrow();
    await expect(createAppointment(office, "degree", form())).rejects.toThrow();
    await expect(createAppointment(office, "bulldog", form({ businessId: "-" }))).rejects.toThrow(/business/);

    // Business: a new contact joins the business; an existing contact must be one of its own.
    const b = await createBusiness(office, "bulldog", { legalName: "Acme Builders", dba: "", showDba: false, industry: "", email: "", phone: "", street: "", unit: "", city: "", state: "", zip: "", billingSame: true, billStreet: "", billUnit: "", billCity: "", billState: "", billZip: "", notes: "", contactMode: "none" });
    const r = await createAppointment(office, "bulldog", form({ businessId: b.id, firstName: "Ann", lastName: "Builder", phone: "", email: "ann@acme.test" }));
    if (!("kind" in r)) throw new Error("expected a save");
    const ann = await getAppointment(office, r.id);
    expect(ann.customer.business?.id).toBe(b.id);
    const other = await createCustomer(office, { name: "Not Acme", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
    await expect(createAppointment(office, "bulldog", form({ businessId: b.id, customerId: other.id }))).rejects.toThrow(/that business/);
  });

  it("warns about a double booking and saves anyway when told to", async () => {
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const first = await createAppointment(office, "bulldog", form({ userId: office.id }));
    if (!("kind" in first)) throw new Error("expected a save");
    const clash = await createAppointment(office, "bulldog", form({ userId: office.id, type: "Punch-Out", start: "13:30", end: "15:00", firstName: "Lee" }));
    expect("conflicts" in clash && clash.conflicts[0]).toMatch(/^office: Site Visit \(Dana Sample\)/);
    expect(await db.appointment.count()).toBe(1);
    const forced = await createAppointment(office, "bulldog", form({ userId: office.id, type: "Punch-Out", start: "13:30", end: "15:00", firstName: "Lee" }), { force: true });
    expect("kind" in forced).toBe(true);
    // Moving the first one onto itself is no clash with itself; onto the second one is.
    expect(await updateAppointment(office, first.id, { type: "Site Visit", color: "mint", userId: office.id, date: "2031-05-06", start: "13:00", end: "13:45", street: "", unit: "", city: "", state: "", zip: "", details: "" })).toMatchObject({ conflicts: [expect.stringMatching(/Punch-Out/)] });
  });

  it("changes and deletes an appointment", async () => {
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const r = await createAppointment(office, "bulldog", form());
    if (!("kind" in r)) throw new Error("expected a save");
    await updateAppointment(office, r.id, { type: "Quality Control", color: "teal", userId: "", date: "2031-05-07", start: "09:00", end: "09:30", street: "9 New St", unit: "Apt 2", city: "Cincinnati", state: "OH", zip: "45202", details: "" });
    const a = await getAppointment(office, r.id);
    expect(a).toMatchObject({ type: "Quality Control", color: "teal", address: "9 New St Apt 2, Cincinnati, OH 45202" });
    expect(a.start).toEqual(new Date("2031-05-07T13:00:00Z"));
    const customerId = await deleteAppointment(office, r.id);
    expect(await db.appointment.count()).toBe(0);
    expect(await db.activity.count({ where: { customerId, type: "appointment_deleted" } })).toBe(1);
    const stranger = await makeUser("office", "deg@x.test", ["degree"]);
    const again = await createAppointment(office, "bulldog", form());
    if (!("kind" in again)) throw new Error("expected a save");
    await expect(getAppointment(stranger, again.id)).rejects.toThrow(/not found/);
  });
});

describe("confirmations", () => {
  it("sends only when asked, and only to test addresses while Bulldog is in test mode", async () => {
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const quo = createMockQuoClient();
    setQuoClient(quo);
    const mail = createMockEmailClient();
    mail.sent.length = 0;
    setEmailClient(mail);
    await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100", emailFrom: "office@bulldog.test" } });

    // Not ticked: nothing goes.
    const quiet = await createAppointment(office, "bulldog", form());
    expect("kind" in quiet && quiet.sent).toEqual([]);

    // Ticked, but the customer isn't a test address: refused and logged, the appointment still saves.
    const blocked = await createAppointment(office, "bulldog", form({ sendEmail: true, sendSms: true, start: "15:00", end: "16:00" }));
    if (!("kind" in blocked)) throw new Error("expected a save");
    expect(blocked.sent.map((s) => [s.channel, s.ok])).toEqual([["email", false], ["sms", false]]);
    expect(blocked.sent[1]!.reason).toMatch(/test mode/);
    expect(quo.sent).toEqual([]);
    expect(await db.outboundMessage.count({ where: { kind: "appointment", recordId: blocked.id, status: "failed" } })).toBe(2);

    await db.company.update({ where: { id: "bulldog" }, data: { testPhones: ["+15135550141"], testEmails: ["dana@example.test"] } });
    const ok = await createAppointment(office, "bulldog", form({ sendEmail: true, sendSms: true, start: "16:00", end: "17:00", userId: office.id, smsBody: "Hi {first-name}, see you {appointment-date} at {appointment-time} at {appointment-location}. {salesperson-name}" }));
    if (!("kind" in ok)) throw new Error("expected a save");
    expect(ok.sent.every((s) => s.ok)).toBe(true);
    expect(quo.sent).toEqual([{ to: "+15135550141", content: "Hi Dana, see you Tuesday, May 6 at 4:00 PM at 4 Test Ave, Mason, OH 45040. office" }]);
    expect(mail.sent.at(-1)).toMatchObject({ to: "dana@example.test", subject: "Your Site Visit with Bulldog Remodel Group" });
    expect((await getAppointment(office, ok.id)).messages.map((m) => [m.channel, m.status])).toEqual(expect.arrayContaining([["sms", "sent"], ["email", "sent"]]));

    // A contact who opted out of texts gets none.
    await db.customer.updateMany({ data: { smsOptOut: true } });
    const out = await createAppointment(office, "bulldog", form({ sendSms: true, start: "18:00", end: "19:00" }));
    expect("kind" in out && out.sent[0]).toMatchObject({ channel: "sms", ok: false, reason: expect.stringMatching(/not to get texts/) });
  });
});

describe("contact tabs", () => {
  it("counts and lists the contact's deals, appointments and messages with this company only", async () => {
    const { contactTabs } = await import("@/lib/services/contact-tabs");
    const { listCustomers } = await import("@/lib/services/customers");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const est = await createAppointment(office, "bulldog", form({ type: "On-Site Estimate", dealName: "Deck", color: "purple" }));
    if (!("kind" in est)) throw new Error("expected a save");
    const visit = await createAppointment(office, "bulldog", form({ start: "15:00", end: "16:00", sendSms: true }));
    if (!("kind" in visit)) throw new Error("expected a save");
    const customerId = (await getAppointment(office, visit.id)).customer.id;

    const t = await contactTabs(office, "bulldog", customerId, "2031-01-01");
    expect(t.counts).toMatchObject({ deals: 1, work: 0, appointments: 2, invoices: 0, payments: 0, tasksOpen: 0, files: 0, emails: 0, texts: 1 });
    expect(t.deals.map((d) => [d.title, d.stage])).toEqual([["Deck", "estimate_scheduled"]]);
    expect(t.appointments.map((a) => a.type)).toEqual(["Site Visit", "On-Site Estimate"]);
    expect(t.sms[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/test mode/) });
    expect(t.money).toEqual({ openBalanceCents: 0, lifetimeCents: 0, unpaid: 0 });

    const degreeOnly = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(contactTabs(degreeOnly, "bulldog", customerId, "2031-01-01")).rejects.toThrow();

    // Contact list "Show Business": only contacts that belong to a business.
    const b = await createBusiness(office, "bulldog", { legalName: "Acme", dba: "", showDba: false, industry: "", email: "", phone: "", street: "", unit: "", city: "", state: "", zip: "", billingSame: true, billStreet: "", billUnit: "", billCity: "", billState: "", billZip: "", notes: "", contactMode: "none" });
    await createAppointment(office, "bulldog", form({ businessId: b.id, firstName: "Ann", lastName: "Acme", phone: "", email: "ann@acme.test", start: "17:00", end: "18:00" }));
    const all = await listCustomers(office, { companyKind: "remodel", companyId: "bulldog" });
    const biz = await listCustomers(office, { companyKind: "remodel", companyId: "bulldog", withBusiness: true });
    expect(all.length).toBe(2);
    expect(biz.map((c) => c.name)).toEqual(["Ann Acme"]);
  });
});
