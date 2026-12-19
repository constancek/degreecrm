import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { embedCode } from "@/lib/booking-form";
import { db } from "@/lib/db";
import { isClientPath } from "@/lib/hosts";
import * as B from "@/lib/services/booking-forms";
import { addDaysYmd, easternYmd } from "@/lib/services/dispatch";
import { openPortal, portalByToken, portalFrameFor, revokePortal } from "@/lib/services/portal";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

/** The next day from tomorrow on that falls on `weekday` (0 = Sunday). */
function nextDay(weekday: number) {
  let d = addDaysYmd(easternYmd(new Date()), 1);
  while (new Date(`${d}T12:00:00Z`).getUTCDay() !== weekday) d = addDaysYmd(d, 1);
  return d;
}
let n = 0;
const request = (over: Partial<B.AppointmentRequestInput> = {}): B.AppointmentRequestInput => ({
  clientId: `client-${++n}-xyz`,
  firstName: "Robin",
  lastName: "Sample",
  email: "Robin@Example.com",
  phone: "(513) 555-0130",
  street: "12 Test St",
  unit: "",
  city: "Cincinnati",
  state: "oh",
  zip: "45202",
  details: "Redo the hall bathroom",
  source: "",
  preferredDate: nextDay(2),
  alternateDate: "",
  times: ["morning"],
  answers: {},
  smsConsent: true,
  accepted: true,
  ...over,
});
const send = (slug: string, over: Partial<B.AppointmentRequestInput> = {}, photos: B.RequestPhoto[] = [], ip: string | null = null) => B.submitAppointmentRequest(slug, request(over), { ip, photos });
const settings = (f: Awaited<ReturnType<typeof B.createBookingForm>>, over: Partial<B.BookingFormSettings> = {}): B.BookingFormSettings => ({
  name: f.name, slug: f.slug, title: f.title, description: f.description, hideDetails: f.hideDetails, hideDates: f.hideDates, allowPhotos: f.allowPhotos, requirePhotos: f.requirePhotos,
  photosLabel: f.photosLabel, showSocials: f.showSocials, showCompany: f.showCompany, leadSource: f.leadSource, thankYouUrl: f.thankYouUrl, dripSequenceId: f.dripSequenceId, days: f.days, ...over,
});

describe("booking forms, the owner's side", () => {
  it("first form is the default; copies get their own link; only the owner, only Bulldog", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "a@x.test", ["bulldog"]);
    const first = await B.createBookingForm(owner, "bulldog", "Default");
    expect(first).toMatchObject({ isDefault: true, slug: "bulldog" });
    const copy = await B.duplicateBookingForm(owner, first.id, "Kitchen Form");
    expect(copy).toMatchObject({ isDefault: false, slug: "kitchen-form" });
    expect((await B.createBookingForm(owner, "bulldog", "Kitchen form")).slug).toBe("kitchen-form-2");
    await expect(B.deleteBookingForm(owner, first.id)).rejects.toThrow(/default/i);
    await B.deleteBookingForm(owner, copy.id);
    await expect(B.createBookingForm(office, "bulldog", "Mine")).rejects.toThrow(/owner/);
    await expect(B.createBookingForm(owner, "degree", "X")).rejects.toThrow(/Bulldog/);
    expect((await B.listBookingForms(office, "bulldog")).map((f) => f.name)).toEqual(["Default", "Kitchen form"]);
    expect(await B.defaultBookingUrl("bulldog")).toMatch(/\/book\/bulldog$/);
    expect(isClientPath("/book/bulldog")).toBe(true);
    expect(embedCode("https://go.x.test/book/bulldog")).toContain('src="https://go.x.test/book/bulldog?embed=1"');
  });

  it("checks settings and questions", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const a = await B.createBookingForm(owner, "bulldog", "A");
    const b = await B.createBookingForm(owner, "bulldog", "B");
    await expect(B.saveBookingForm(owner, b.id, settings(b, { slug: a.slug }))).rejects.toThrow(/already uses/);
    await expect(B.saveBookingForm(owner, b.id, settings(b, { slug: "Not ok!" }))).rejects.toThrow();
    await expect(B.saveBookingForm(owner, b.id, settings(b, { thankYouUrl: "javascript:alert(1)" }))).rejects.toThrow();
    await expect(B.saveBookingForm(owner, b.id, settings(b, { days: [] }))).rejects.toThrow(/at least one day/);
    await expect(B.saveQuestion(owner, b.id, null, { prompt: "Style?", type: "dropdown", required: true, choices: ["Modern"] })).rejects.toThrow(/two choices/);
    await B.saveQuestion(owner, b.id, null, { prompt: "Style?", type: "dropdown", required: true, choices: ["Modern", "Classic"] });
    const q = (await B.getBookingForm(owner, b.id)).questions[0]!;
    await B.saveQuestion(owner, b.id, q.id, { ...q, prompt: "Which style?" });
    expect((await B.getBookingForm(owner, b.id)).questions.map((x) => x.prompt)).toEqual(["Which style?"]);
    await B.deleteQuestion(owner, b.id, q.id);
    expect((await B.getBookingForm(owner, b.id)).questions).toEqual([]);
  });

  it("the code goes out only through messaging, so test mode holds it back", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const f = await B.createBookingForm(owner, "bulldog", "A");
    await expect(B.sendFormCode(owner, f.id, { to: "dev@site.example", note: "" })).rejects.toThrow(/test mode/);
  });
});

describe("booking forms, the customer's side", () => {
  it("makes the contact, a deal in Estimate Requested and the request; the same submit twice makes one", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const f = await B.createBookingForm(owner, "bulldog", "Default");
    const q = (await B.getBookingForm(owner, f.id)).questions[0]!;
    const input = request({ answers: { [q.id]: ["In spring"] } });
    await B.submitAppointmentRequest(f.slug, input, { ip: null, photos: [] });
    await B.submitAppointmentRequest(f.slug, input, { ip: null, photos: [] });
    const deal = await db.deal.findFirstOrThrow({ include: { customer: true, property: true } });
    expect(await db.deal.count()).toBe(1);
    expect(deal).toMatchObject({ stage: "estimate_requested", companyId: "bulldog", notes: "Redo the hall bathroom" });
    expect(deal.customer).toMatchObject({ name: "Robin Sample", phone: "+15135550130", email: "robin@example.com", smsOptOut: false });
    expect(deal.property).toMatchObject({ street: "12 Test St", state: "OH" });
    expect(await B.dealRequest(deal.id)).toMatchObject({ preferredDate: input.preferredDate, times: ["morning"], answers: [{ prompt: "How soon are you looking to start?", answer: "In spring" }] });
    expect((await B.listBookingForms(owner, "bulldog"))[0]!.submissions).toBe(1);
    expect(await db.activity.count({ where: { type: "booking_request", dealId: deal.id } })).toBe(1);
    // Nothing is sent from the form itself.
    expect(await db.outboundMessage.count()).toBe(0);
  });

  it("never changes a known contact, and no consent means no texts for a new one", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const f = await B.createBookingForm(owner, "bulldog", "Default");
    const known = await db.customer.create({ data: { name: "Robin Real", phone: "+15135550130", email: "real@example.com" } });
    await send(f.slug, { smsConsent: false });
    expect(await db.customer.findUniqueOrThrow({ where: { id: known.id } })).toMatchObject({ name: "Robin Real", email: "real@example.com", smsOptOut: false });
    expect((await B.dealRequest((await db.deal.findFirstOrThrow()).id))!.name).toBe("Robin Sample");
    await send(f.slug, { phone: "5135550131", email: "new@example.com", smsConsent: false });
    expect((await db.customer.findFirstOrThrow({ where: { phone: "+15135550131" } })).smsOptOut).toBe(true);
  });

  it("holds the form's rules on the server", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const f = await B.createBookingForm(owner, "bulldog", "Default");
    await B.saveBookingForm(owner, f.id, settings(f, { days: [2], allowPhotos: true, requirePhotos: true, thankYouUrl: "https://site.example/thanks", leadSource: "Website" }));
    await B.saveQuestion(owner, f.id, null, { prompt: "Style?", type: "dropdown", required: true, choices: ["Modern", "Classic"] });
    const style = (await B.getBookingForm(owner, f.id)).questions.find((q) => q.prompt === "Style?")!;
    const photo = { photo: { type: "image/jpeg", bytes: Buffer.from("photo") }, thumb: { type: "image/jpeg", bytes: Buffer.from("thumb") } };
    const ok = { answers: { [style.id]: ["Modern"] } };
    await expect(send(f.slug, { ...ok, details: "short" }, [photo])).rejects.toThrow(/10 characters/);
    await expect(send(f.slug, { ...ok, preferredDate: nextDay(0) }, [photo])).rejects.toThrow(/on Tuesday/);
    await expect(send(f.slug, { ...ok, preferredDate: easternYmd(new Date()) }, [photo])).rejects.toThrow(/tomorrow/);
    await expect(send(f.slug, { ...ok, times: [] }, [photo])).rejects.toThrow(/time of day/);
    await expect(send(f.slug, {}, [photo])).rejects.toThrow(/Style/);
    await expect(send(f.slug, { answers: { [style.id]: ["Other"] } }, [photo])).rejects.toThrow(/choices/);
    await expect(send(f.slug, ok)).rejects.toThrow(/photo/);
    await expect(send(f.slug, { ...ok, accepted: false }, [photo])).rejects.toThrow(/Terms/);
    await expect(send("nope", ok)).rejects.toThrow(/isn't available/);
    expect(await db.deal.count()).toBe(0);
    expect(await send(f.slug, ok, [photo])).toEqual({ thankYouUrl: "https://site.example/thanks" });
    const deal = await db.deal.findFirstOrThrow({ include: { photos: true } });
    expect(deal.source).toBe("Website");
    expect(deal.photos).toHaveLength(1);
    expect(deal.photos[0]!.uploadedByName).toBe("Robin Sample (customer)");
  });

  it("stops a flood from one address", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const f = await B.createBookingForm(owner, "bulldog", "Default");
    for (let i = 0; i < 5; i++) await send(f.slug, {}, [], "203.0.113.9");
    await expect(send(f.slug, {}, [], "203.0.113.9")).rejects.toThrow(/Too many/);
    await send(f.slug, {}, [], "203.0.113.10");
  });

  it("starts the sequence the form picks, instead of the stage's default", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const f = await B.createBookingForm(owner, "bulldog", "Default");
    const seq = (name: string, isDefault: boolean) => db.dripSequence.create({ data: { companyId: "bulldog", board: "deal", stageKey: "estimate_requested", name, isDefault, active: true, steps: { create: { name: "Hi", waitMinutes: 60, method: "email", subject: "Hi", body: "Hi" } } } });
    await seq("Usual", true);
    const special = await seq("From the website", false);
    await B.saveBookingForm(owner, f.id, settings(f, { dripSequenceId: special.id }));
    await send(f.slug);
    const deal = await db.deal.findFirstOrThrow();
    const live = await db.dripEnrollment.findMany({ where: { dealId: deal.id, status: "active" } });
    expect(live.map((e) => e.sequenceId)).toEqual([special.id]);
  });
});

it("portal frame: request appointment, email settings and brand links; lists gone once the portal is turned off", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const sam = await db.customer.create({ data: { name: "Sam Sample" } });
  const p = await openPortal(owner, sam.id, "bulldog");
  expect((await portalByToken(p.token))!.frame.links.appointment).toBeNull();
  await B.createBookingForm(owner, "bulldog", "Default");
  await db.company.update({ where: { id: "bulldog" }, data: { website: "https://site.example", socials: { facebook: "https://facebook.example/b" } } });
  const f = (await portalFrameFor("bulldog", sam.id))!;
  expect(f.links).toMatchObject({ proposals: `/portal/${p.token}/proposals`, invoices: `/portal/${p.token}/invoices`, appointment: `/portal/${p.token}/appointment`, settings: `/portal/${p.token}/settings`, website: "https://site.example" });
  expect(f.socials).toMatchObject([{ key: "facebook", label: "Facebook" }]);
  await revokePortal(owner, sam.id, "bulldog");
  const off = (await portalFrameFor("bulldog", sam.id))!;
  expect(off.links).toMatchObject({ proposals: null, invoices: null });
  expect(off.links.appointment).toMatch(/\/book\/bulldog$/);
  expect(off.links.settings).toContain(`/u/${sam.id}.bulldog.`);
});

it("portal frame: a customer who never had a portal gets one when they open a document; Degree gets none", async () => {
  const sam = await db.customer.create({ data: { name: "Sam Sample" } });
  expect(await portalFrameFor("bulldog", null)).toBeNull();
  expect(await portalFrameFor("degree", sam.id)).toBeNull();
  const f = (await portalFrameFor("bulldog", sam.id))!;
  const row = await db.customerPortal.findFirstOrThrow({ where: { customerId: sam.id } });
  expect(f.links.proposals).toBe(`/portal/${row.token}/proposals`);
  await portalFrameFor("bulldog", sam.id);
  expect(await db.customerPortal.count({ where: { customerId: sam.id } })).toBe(1);
});
