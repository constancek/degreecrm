// Bulldog calendars: named company calendars, conflict warnings, and copies in Google Calendar.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { createMockCalendarClient, setCalendarClient } from "@/lib/integrations/google-calendar";
import { calendarIdFor, listCompanyCalendars, saveCompanyCalendar, setCompanyCalendarActive } from "@/lib/services/company-calendars";
import { appointmentConflicts, createDeal, deleteDeal, scheduleDeal } from "@/lib/services/deals";
import { deleteJobEvent, jobEventConflicts, saveJobEvent, scheduleEvents } from "@/lib/services/job-schedule";
import { myGoogleCalendars, setMyGoogleCalendars } from "@/lib/services/google-calendars";
import { makeUser, resetDb } from "./helpers";

const gcal = createMockCalendarClient();
setCalendarClient(gcal);

beforeEach(async () => {
  await resetDb();
  gcal.events.clear();
  gcal.calendars.clear();
});
afterAll(async () => {
  setCalendarClient(null);
  await db.$disconnect();
});

const dealInput = (title: string) => ({ title, customerName: "Pat Doe", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", source: "", stage: "warm" as const, valueCents: 0, notes: "" });
const item = (extra: object = {}) => ({ type: "work" as const, title: "Tile", startDate: "2027-01-12", endDate: "2027-01-12", startTime: "09:00", endTime: "12:00", crewIds: [] as string[], userId: null as string | null, notes: "", ...extra });

async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const office = await makeUser("office", "f@x.test", ["bulldog"]);
  const customer = await db.customer.create({ data: { name: "Sam Sample" } });
  const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1001", customerId: customer.id, title: "Hall bath", status: "scheduled", totalCents: 0, depositCents: 0 } });
  const crew = await db.worker.create({ data: { kind: "sub", firstName: "Ana", lastName: "Tile", phone: "+15135550111", companyIds: ["bulldog"], status: "approved" } });
  return { owner, office, job, crew };
}

it("the owner keeps named calendars; archived ones stay listed but can't be picked", async () => {
  const { owner, office } = await setup();
  await expect(saveCompanyCalendar(office, "bulldog", null, { name: "Crew A", color: "blue" })).rejects.toThrow(/Only the owner/);
  const a = await saveCompanyCalendar(owner, "bulldog", null, { name: "Crew A", color: "blue" });
  await saveCompanyCalendar(owner, "bulldog", null, { name: "Sales", color: "red" });
  await expect(saveCompanyCalendar(owner, "bulldog", null, { name: "crew a", color: "green" })).rejects.toThrow(/already a calendar/);
  await saveCompanyCalendar(owner, "bulldog", a.id, { name: "Crew A (tile)", color: "teal" });
  expect((await listCompanyCalendars(office, "bulldog")).map((c) => [c.name, c.color])).toEqual([["Crew A (tile)", "teal"], ["Sales", "red"]]);

  await setCompanyCalendarActive(owner, "bulldog", a.id, false);
  expect((await listCompanyCalendars(office, "bulldog")).map((c) => c.name)).toEqual(["Sales"]);
  expect(await listCompanyCalendars(office, "bulldog", { includeArchived: true })).toHaveLength(2);
  expect(await calendarIdFor("bulldog", "")).toBeNull();
  await expect(calendarIdFor("degree", a.id)).rejects.toThrow(/company's calendars/);
});

it("schedule items go on a calendar and the Job Schedule filters by it", async () => {
  const { owner, job } = await setup();
  const crewA = await saveCompanyCalendar(owner, "bulldog", null, { name: "Crew A", color: "blue" });
  await saveJobEvent(owner, job.id, null, item({ calendarId: crewA.id }));
  await saveJobEvent(owner, job.id, null, item({ title: "Delivery" }));
  const range = { from: "2027-01-11", to: "2027-01-13" };
  expect((await scheduleEvents(owner, "bulldog", { ...range, calendarIds: [crewA.id] })).map((e) => e.title)).toEqual(["Tile"]);
  expect((await scheduleEvents(owner, "bulldog", { ...range, calendarIds: ["none"] })).map((e) => e.title)).toEqual(["Delivery"]);
  expect(await scheduleEvents(owner, "bulldog", range)).toHaveLength(2);
});

it("warns about the same crew member, the same person, a Degree visit and Google busy time", async () => {
  const { owner, office, job, crew } = await setup();
  const first = await saveJobEvent(owner, job.id, null, item({ crewIds: [crew.id], userId: office.id }));

  // Same crew member, overlapping hours; editing the item itself is not a clash.
  expect(await jobEventConflicts(null, item({ startTime: "11:00", endTime: "13:00", crewIds: [crew.id] }))).toEqual([expect.stringMatching(/^Ana Tile: Tile \(BRG-1001\), Tue, Jan 12/)]);
  expect(await jobEventConflicts(null, item({ startTime: "13:00", endTime: "15:00", crewIds: [crew.id] }))).toEqual([]);
  expect(await jobEventConflicts(first.id, item({ crewIds: [crew.id] }))).toEqual([]);

  // A sales appointment for the person in charge of that item.
  const deal = await createDeal(owner, "bulldog", dealInput("Deck"));
  const appt = { date: "2027-01-12", time: "10:00", minutes: 60, type: "Estimate", with: "", userId: office.id, calendarId: null };
  expect(await appointmentConflicts(deal.id, appt)).toEqual([expect.stringMatching(/^f: Tile \(BRG-1001\)/)]);
  await scheduleDeal(owner, deal.id, { ...appt, time: "15:00" });
  const other = await createDeal(owner, "bulldog", dealInput("Kitchen"));
  expect(await appointmentConflicts(other.id, { ...appt, time: "15:30" })).toEqual([expect.stringMatching(/Estimate, Deck \(Pat Doe\)/)]);
  expect(await appointmentConflicts(deal.id, { ...appt, time: "15:30" })).toEqual([]); // moving the same appointment

  // A Degree visit for the same person.
  const lead = await db.lead.create({ data: { title: "No heat", trade: "hvac", customer: { create: { name: "Dee" } } } });
  await db.visit.create({ data: { leadId: lead.id, techId: office.id, kind: "estimate", start: new Date("2027-01-13T14:00:00Z"), end: new Date("2027-01-13T15:00:00Z") } });
  expect(await appointmentConflicts(other.id, { ...appt, date: "2027-01-13", time: "09:30" })).toEqual([expect.stringMatching(/Degree service call, No heat \(Dee\)/)]);

  // Google busy time, including a second calendar the person chose; CRM-made copies don't count twice.
  await db.user.update({ where: { id: office.id }, data: { googleRefreshToken: encrypt("rt-office") } });
  gcal.calendars.set("rt-office", [{ id: "primary", name: "Main", primary: true }, { id: "family", name: "Family", primary: false }]);
  await gcal.upsertEvent("rt-office", { eventId: null, location: "", description: "", summary: "Dentist", start: new Date("2027-01-14T15:00:00Z"), end: new Date("2027-01-14T16:00:00Z") });
  const fam = await gcal.upsertEvent("rt-office", { eventId: null, location: "", description: "", summary: "School play", start: new Date("2027-01-15T15:00:00Z"), end: new Date("2027-01-15T16:00:00Z") });
  gcal.events.set(fam, { ...gcal.events.get(fam)!, calendarId: "family" });
  expect(await appointmentConflicts(other.id, { ...appt, date: "2027-01-14", time: "10:30" })).toEqual([expect.stringMatching(/busy in Google Calendar/)]);
  expect(await appointmentConflicts(other.id, { ...appt, date: "2027-01-15", time: "10:30" })).toEqual([]);
  await setMyGoogleCalendars(office, ["family", "not-mine", "primary"]);
  expect((await myGoogleCalendars(office)).chosen).toEqual(["family"]);
  expect(await appointmentConflicts(other.id, { ...appt, date: "2027-01-15", time: "10:30" })).toEqual([expect.stringMatching(/busy in Google Calendar/)]);
  expect(await appointmentConflicts(other.id, { ...appt, time: "15:30", userId: office.id })).toHaveLength(1);
});

it("copies appointments and schedule items to the person's Google Calendar and removes them", async () => {
  const { owner, office, job } = await setup();
  await db.user.update({ where: { id: office.id }, data: { googleRefreshToken: encrypt("rt-office") } });
  const sales = await saveCompanyCalendar(owner, "bulldog", null, { name: "Sales", color: "red" });

  const deal = await createDeal(owner, "bulldog", dealInput("Deck"));
  await scheduleDeal(owner, deal.id, { date: "2027-01-12", time: "14:30", minutes: 90, type: "Estimate", with: "ignored", userId: office.id, calendarId: sales.id });
  let row = await db.deal.findUniqueOrThrow({ where: { id: deal.id } });
  expect(row).toMatchObject({ appointmentWith: office.name, appointmentCalendarId: sales.id, syncState: "synced", stage: "estimate_scheduled" });
  expect(row.appointmentEnd!.getTime() - row.appointmentAt!.getTime()).toBe(90 * 60_000);
  const copy = gcal.events.get(row.googleEventId!)!;
  expect(copy).toMatchObject({ owner: "rt-office", summary: "Estimate: Pat Doe", crmItem: `deal:${deal.id}` });

  // Nobody picked: no copy, and the old one goes.
  await scheduleDeal(owner, deal.id, { date: "2027-01-12", time: "14:30", minutes: 60, type: "Estimate", with: "Someone", userId: null, calendarId: null });
  row = await db.deal.findUniqueOrThrow({ where: { id: deal.id } });
  expect(row).toMatchObject({ syncState: "skipped", googleEventId: null, appointmentWith: "Someone" });
  expect(gcal.events.get(copy.id)!.status).toBe("cancelled");

  const ev = await saveJobEvent(owner, job.id, null, item({ userId: office.id, endDate: "2027-01-14" }));
  const saved = await db.jobEvent.findUniqueOrThrow({ where: { id: ev.id } });
  expect(saved.syncState).toBe("synced");
  expect(gcal.events.get(saved.googleEventId!)).toMatchObject({ allDay: { startDate: "2027-01-12", endDate: "2027-01-15" }, crmItem: `jobEvent:${ev.id}` });
  await deleteJobEvent(owner, ev.id);
  expect(gcal.events.get(saved.googleEventId!)!.status).toBe("cancelled");

  await scheduleDeal(owner, deal.id, { date: "2027-01-12", time: "14:30", minutes: 60, type: "Estimate", with: "", userId: office.id, calendarId: null });
  const id = (await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).googleEventId!;
  await deleteDeal(owner, deal.id);
  expect(gcal.events.get(id)!.status).toBe("cancelled");
});
