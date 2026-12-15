// Bulldog's public booking forms (DripJobs "Booking Form"). The owner makes as many as needed; each has its own link,
// go.<host>/book/<slug>, that can be embedded on any website. A submitted form makes the contact (or finds it by phone or
// email), a deal in Estimate Requested and an AppointmentRequest with what was written. Nothing is sent from here: the
// stage's drip (or the form's own sequence) does the follow-up, through messaging.ts.
// /book without a slug is Degree's form (booking.ts) and has nothing to do with this.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { MAX_PHOTOS, MAX_PHOTO_BYTES, TIMES_OF_DAY, TIME_KEYS, daysText, isOpenDay, questionSchema, questionsOf, slugOf, buttonCode, embedCode, type BookingQuestion } from "@/lib/booking-form";
import { formatYmd } from "@/lib/format";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { isYmd } from "@/lib/ymd";
import { incomingDefaults } from "./app-settings";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { noteCardMoved } from "./automations";
import { requireCompany } from "./companies";
import { addDaysYmd, easternYmd } from "./dispatch";
import { switchDealDrip } from "./drips";
import { RateLimitedError } from "./intake";
import { findOrCreateCustomer, findOrCreateProperty } from "./leads";
import { sendEmailAs } from "./messaging";
import { composeMessage } from "./outbound";
import { flushOutboxSoon } from "./outbox";
import { storeRequestPhotos } from "./photos";

export const bookingFormUrl = (slug: string) => `${clientUrl()}/book/${slug}`;

async function remodel(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (c.kind !== "remodel") throw new ValidationError("Booking forms are for Bulldog");
  return c;
}
async function owned(actor: Actor, id: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes booking forms");
  const form = await db.bookingForm.findUnique({ where: { id } });
  if (!form) throw new NotFoundError("Booking form not found");
  return form;
}

// ---- The owner's side ----------------------------------------------------------------------------

/** Every form with its link and how many were submitted, the default first. */
export async function listBookingForms(actor: Actor, companyId: string) {
  await remodel(actor, companyId);
  const rows = await db.bookingForm.findMany({ where: { companyId }, include: { _count: { select: { requests: true } } }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  return rows.map((f) => ({ id: f.id, name: f.name, isDefault: f.isDefault, url: bookingFormUrl(f.slug), submissions: f._count.requests }));
}

export async function getBookingForm(actor: Actor, id: string) {
  const form = await db.bookingForm.findUnique({ where: { id }, include: { company: { select: { id: true, name: true } } } });
  if (!form) throw new NotFoundError("Booking form not found");
  requireCompany(actor, form.companyId);
  // The sequences a new request can start: those on Estimate Requested.
  const sequences = await db.dripSequence.findMany({ where: { companyId: form.companyId, board: "deal", pipelineId: null, stageKey: "estimate_requested" }, orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }], select: { id: true, name: true, isDefault: true, active: true } });
  return { ...form, questions: questionsOf(form.questions), url: bookingFormUrl(form.slug), sequences };
}

/** A free link name: the wanted one, else with -2, -3… */
async function freeSlug(wanted: string) {
  const base = wanted || "form";
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await db.bookingForm.count({ where: { slug } }))) return slug;
  }
}

const nameInput = z.string().trim().min(1, "Give the form a name").max(100);

/** The first form is the company's default. */
export async function createBookingForm(actor: Actor, companyId: string, rawName: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes booking forms");
  const company = await remodel(actor, companyId);
  const name = nameInput.parse(rawName);
  const first = !(await db.bookingForm.count({ where: { companyId } }));
  const questions: BookingQuestion[] = first ? [{ id: randomUUID(), prompt: "How soon are you looking to start?", type: "short", required: false, choices: [] }] : [];
  return db.bookingForm.create({ data: { companyId, name, questions, isDefault: first, slug: await freeSlug(first ? slugOf(company.shortName) : slugOf(name)) } });
}

export async function duplicateBookingForm(actor: Actor, id: string, rawName: string) {
  const { id: _id, createdAt: _c, updatedAt: _u, questions, ...f } = await owned(actor, id);
  void [_id, _c, _u];
  const name = nameInput.parse(rawName);
  return db.bookingForm.create({ data: { ...f, questions: questions as Prisma.InputJsonValue, name, isDefault: false, slug: await freeSlug(slugOf(name)) } });
}

/** Requests that came through it stay. */
export async function deleteBookingForm(actor: Actor, id: string) {
  const form = await owned(actor, id);
  if (form.isDefault) throw new ValidationError("The default form can't be deleted");
  await db.bookingForm.delete({ where: { id } });
}

const settingsInput = z.object({
  name: nameInput,
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "The link can have letters, numbers and single dashes").max(50, "Keep the link under 50 characters"),
  title: z.string().trim().max(150),
  description: z.string().trim().max(1000),
  hideDetails: z.boolean(),
  hideDates: z.boolean(),
  allowPhotos: z.boolean(),
  requirePhotos: z.boolean(),
  photosLabel: z.string().trim().max(200),
  showSocials: z.boolean(),
  showCompany: z.boolean(),
  leadSource: z.string().trim().max(60),
  thankYouUrl: z.string().trim().max(500).refine((v) => !v || /^https:\/\/[^\s/]+\.[^\s]+$/i.test(v), "The thank-you page starts with https://"),
  dripSequenceId: z.string().nullable(),
  days: z.array(z.number().int().min(0).max(6)).transform((d) => [...new Set(d)].sort()),
});
export type BookingFormSettings = z.input<typeof settingsInput>;

export async function saveBookingForm(actor: Actor, id: string, raw: BookingFormSettings) {
  const form = await owned(actor, id);
  const d = settingsInput.parse(raw);
  if (!d.hideDates && !d.days.length) throw new ValidationError("Pick at least one day, or hide the appointment dates");
  if (await db.bookingForm.count({ where: { slug: d.slug, id: { not: id } } })) throw new ValidationError("Another form already uses that link");
  if (d.dripSequenceId && !(await db.dripSequence.count({ where: { id: d.dripSequenceId, companyId: form.companyId, board: "deal", pipelineId: null, stageKey: "estimate_requested" } }))) throw new ValidationError("Pick a sequence on Estimate Requested");
  await db.bookingForm.update({ where: { id }, data: { ...d, requirePhotos: d.allowPhotos && d.requirePhotos } });
}

/** Adds (no id) or changes one question. */
export async function saveQuestion(actor: Actor, formId: string, questionId: string | null, raw: Omit<BookingQuestion, "id">) {
  const form = await owned(actor, formId);
  const list = questionsOf(form.questions);
  const q = questionSchema.parse({ ...raw, choices: raw.type === "short" ? [] : raw.choices, id: questionId ?? randomUUID() });
  if (new Set(q.choices.map((c) => c.toLowerCase())).size !== q.choices.length) throw new ValidationError("Two choices are the same");
  if (questionId && !list.some((x) => x.id === questionId)) throw new NotFoundError("Question not found");
  if (!questionId && list.length >= 20) throw new ValidationError("Up to 20 questions");
  await db.bookingForm.update({ where: { id: formId }, data: { questions: questionId ? list.map((x) => (x.id === questionId ? q : x)) : [...list, q] } });
}

export async function deleteQuestion(actor: Actor, formId: string, questionId: string) {
  const form = await owned(actor, formId);
  await db.bookingForm.update({ where: { id: formId }, data: { questions: questionsOf(form.questions).filter((q) => q.id !== questionId) } });
}

/** What "Send booking link" starts with: the forms, and the email and text wording. Null when there is no form yet. */
export async function bookingLinkDraft(actor: Actor, companyId: string) {
  const forms = await listBookingForms(actor, companyId);
  if (!forms.length) return null;
  const [email, sms] = await Promise.all([composeMessage(actor, "booking_link", forms[0]!.id, "email"), composeMessage(actor, "booking_link", forms[0]!.id, "sms")]);
  return { forms: forms.map((f) => ({ id: f.id, name: f.name, url: f.url })), email: { subject: email.subject, body: email.body, problems: email.problems }, sms: { body: sms.body, problems: sms.problems } };
}
export type BookingLinkDraft = NonNullable<Awaited<ReturnType<typeof bookingLinkDraft>>>;

/** Emails the website code of a form to whoever looks after the website. */
export async function sendFormCode(actor: Actor, formId: string, raw: { to: string; note: string }) {
  const form = await owned(actor, formId);
  const d = z.object({ to: z.string().trim().email("Enter the developer's email address"), note: z.string().trim().max(2000) }).parse(raw);
  const company = await db.company.findUniqueOrThrow({ where: { id: form.companyId } });
  const url = bookingFormUrl(form.slug);
  const text = [d.note, `Here is the code for ${company.name}'s booking form.`, `To show the form on a page, paste this where it should appear:\n${embedCode(url)}`, `Or add a Book Now button that opens it:\n${buttonCode(url)}`, `Direct link: ${url}`].filter(Boolean).join("\n\n");
  await sendEmailAs(company, { to: d.to, subject: `Booking form code for the ${company.name} website`, text });
}

// ---- The customer's side -------------------------------------------------------------------------

async function bySlug(slug: string) {
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return null;
  const form = await db.bookingForm.findUnique({ where: { slug }, include: { company: true } });
  return form?.company.kind === "remodel" ? form : null;
}

/** What the public page needs; null for an unknown link. */
export async function publicBookingForm(slug: string) {
  const form = await bySlug(slug);
  if (!form) return null;
  const sources = form.leadSource ? [] : (await db.leadSourceName.findMany({ where: { companyId: form.companyId, active: true, internal: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } })).map((s) => s.name);
  return { form, questions: questionsOf(form.questions), sources };
}

/** The company's default form, for the customer portal's "Request appointment". */
export async function defaultBookingUrl(companyId: string) {
  const f = await db.bookingForm.findFirst({ where: { companyId, isDefault: true }, select: { slug: true } });
  return f && bookingFormUrl(f.slug);
}

const need = (what: string, max = 100) => z.string().trim().min(1, `Enter your ${what}`).max(max);
const requestInput = z.object({
  clientId: z.string().regex(/^[\w-]{8,64}$/),
  firstName: need("first name"),
  lastName: need("last name"),
  email: z.string().transform((v, ctx) => normalizeEmail(v) ?? (ctx.addIssue({ code: "custom", message: "Enter a valid email address" }), "")),
  phone: z.string().transform((v, ctx) => normalizePhone(v) ?? (ctx.addIssue({ code: "custom", message: "Enter a 10-digit phone number" }), "")),
  street: need("address", 200),
  unit: z.string().trim().max(60),
  city: need("city"),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/, "Use the two-letter state, like OH"),
  zip: z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit ZIP code"),
  details: z.string().trim().max(5000),
  source: z.string().trim().max(60),
  preferredDate: z.string(),
  alternateDate: z.string(),
  times: z.array(z.enum(TIME_KEYS)),
  answers: z.record(z.string(), z.array(z.string().trim().max(1000))),
  smsConsent: z.boolean(),
  accepted: z.boolean(),
});
export type AppointmentRequestInput = z.input<typeof requestInput>;
export type RequestPhoto = { photo: { type: string; bytes: Buffer }; thumb: { type: string; bytes: Buffer } };

const MAX_PER_IP_PER_HOUR = 5;

/** A customer submits the form. Returns where to go next ("" = our thank-you message). */
export async function submitAppointmentRequest(slug: string, raw: AppointmentRequestInput, meta: { ip: string | null; photos: RequestPhoto[]; now?: Date }) {
  const now = meta.now ?? new Date();
  const found = await publicBookingForm(slug);
  if (!found) throw new ValidationError("This form isn't available any more. Please call us.");
  const { form, questions, sources } = found;
  const d = requestInput.parse(raw);
  const done = { thankYouUrl: form.thankYouUrl };
  if (await db.appointmentRequest.count({ where: { clientId: d.clientId } })) return done; // the same submit, sent twice

  if (!form.hideDetails && d.details.length < 10) throw new ValidationError("Tell us a little more about your project (at least 10 characters)");
  if (sources.length && !sources.includes(d.source)) throw new ValidationError("Tell us how you heard about us");
  if (!form.hideDates) {
    const today = easternYmd(now);
    const check = (ymd: string, what: string) => {
      if (!isYmd(ymd)) throw new ValidationError(`Pick a ${what} date`);
      if (ymd <= today || ymd > addDaysYmd(today, 365)) throw new ValidationError(`Pick a ${what} date from tomorrow on`);
      if (!isOpenDay(ymd, form.days)) throw new ValidationError(`We book appointments on ${daysText(form.days)}. Pick another ${what} date.`);
    };
    check(d.preferredDate, "preferred");
    if (d.alternateDate) check(d.alternateDate, "alternate");
    if (!d.times.length) throw new ValidationError("Pick the time of day that works best");
  }
  const answers = questions.flatMap((q) => {
    const given = (d.answers[q.id] ?? []).filter(Boolean);
    if (q.required && !given.length) throw new ValidationError(`Please answer: ${q.prompt}`);
    if (q.type !== "short" && given.some((a) => !q.choices.includes(a))) throw new ValidationError(`Pick from the choices: ${q.prompt}`);
    return given.length ? [{ prompt: q.prompt, answer: (q.type === "checkboxes" ? given : given.slice(0, 1)).join(", ") }] : [];
  });
  const photos = form.allowPhotos ? meta.photos : [];
  if (form.requirePhotos && !photos.length) throw new ValidationError("Please add at least one photo");
  if (photos.length > MAX_PHOTOS) throw new ValidationError(`Up to ${MAX_PHOTOS} photos`);
  if (photos.reduce((s, p) => s + p.photo.bytes.length + p.thumb.bytes.length, 0) > MAX_PHOTO_BYTES * 1.1) throw new ValidationError("Those photos are too large. Send fewer.");
  if (!d.accepted) throw new ValidationError("Please accept the Terms and Privacy Policy");
  if (meta.ip && (await db.appointmentRequest.count({ where: { ip: meta.ip, createdAt: { gte: new Date(now.getTime() - 3_600_000) } } })) >= MAX_PER_IP_PER_HOUR) throw new RateLimitedError("Too many requests from here. Please call us instead.");

  const actor = SYSTEM("Booking form");
  const name = `${d.firstName} ${d.lastName}`;
  const address = [[d.street, d.unit].filter(Boolean).join(" "), d.city, `${d.state.toUpperCase()} ${d.zip}`].join(", ");
  const { companyId } = form;
  const deal = await db.$transaction(async (tx) => {
    // Anyone can type a known phone number here, so an existing contact's details are never changed from this form;
    // what was typed stays on the request for the office to compare.
    const known = (await tx.customer.findFirst({ where: { phone: d.phone }, orderBy: { createdAt: "asc" } })) ?? (await tx.customer.findFirst({ where: { email: d.email }, orderBy: { createdAt: "asc" } }));
    const customer = known ?? (await findOrCreateCustomer(tx, actor, { name, phone: d.phone, email: d.email, type: "residential" }));
    // No consent to texts: a new contact starts opted out (the office can change it once they agree).
    if (!known && !d.smsConsent) await tx.customer.update({ where: { id: customer.id }, data: { smsOptOut: true } });
    const property = await findOrCreateProperty(tx, customer.id, { street: d.street, unit: d.unit || undefined, city: d.city, state: d.state, zip: d.zip, county: undefined, notes: undefined });
    const deal = await tx.deal.create({
      data: { companyId, customerId: customer.id, propertyId: property.id, ownerId: customer.ownerId ?? (await incomingDefaults(companyId, tx)).salespersonId, title: name, stage: "estimate_requested", source: form.leadSource || d.source, notes: d.details },
    });
    const request = await tx.appointmentRequest.create({
      data: {
        companyId, formId: form.id, formName: form.name, dealId: deal.id, customerId: customer.id, clientId: d.clientId, name, email: d.email, phone: d.phone, address, details: d.details,
        ...(form.hideDates ? {} : { preferredDate: d.preferredDate, alternateDate: d.alternateDate, times: d.times }),
        answers, smsConsent: d.smsConsent, ip: meta.ip, createdAt: now,
      },
    });
    const when = request.preferredDate ? `, prefers ${formatYmd(request.preferredDate)} (${request.times.map((t) => TIMES_OF_DAY[t as keyof typeof TIMES_OF_DAY].toLowerCase()).join(", ")})` : "";
    await recordActivity(tx, actor, { type: "booking_request", dealId: deal.id, customerId: customer.id, body: `${name} requested an appointment from ${form.name}${when}` });
    await noteCardMoved(tx, { kind: "deal", id: deal.id });
    if (form.dripSequenceId) await switchDealDrip(tx, deal.id, form.dripSequenceId, now);
    return deal;
  });
  // A photo that can't be saved never loses the request.
  if (photos.length) await storeRequestPhotos(companyId, deal.id, name, photos, `req-${randomToken(8)}`).catch((e) => console.error("[booking form photos]", e));
  await flushOutboxSoon();
  return done;
}

/** The request behind a deal, for the deal page. The office already loaded the deal through its own check. */
export async function dealRequest(dealId: string) {
  const r = await db.appointmentRequest.findUnique({ where: { dealId }, include: { customer: { select: { name: true, phone: true, email: true } } } });
  return r && { ...r, answers: r.answers as { prompt: string; answer: string }[] };
}
