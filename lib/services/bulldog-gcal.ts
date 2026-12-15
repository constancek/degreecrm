// Bulldog schedule items and sales appointments, copied into the assigned person's main Google Calendar.
// One-way: changes in Google don't come back (the CRM is the record). Crew (Workers) never sign in, so only the
// office person in charge / the salesperson gets the copy. syncState: none | pending | synced | skipped | error.

import { db } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { getCalendarClient } from "@/lib/integrations/google-calendar";
import { appUrl } from "@/lib/env";
import { addDaysYmd, easternMidnight } from "./dispatch";
import { JOB_EVENT_LABEL } from "./job-schedule";

const address = (p: { street: string; city: string; state: string; zip: string | null } | null) => (p ? [p.street, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "");

async function tokenOf(userId: string | null) {
  if (!userId) return null;
  const u = await db.user.findUnique({ where: { id: userId }, select: { googleRefreshToken: true, active: true } });
  return u?.active && u.googleRefreshToken ? decrypt(u.googleRefreshToken) : null;
}

/** They switched this kind of copy off on My profile. */
async function switchedOff(userId: string | null, kind: "googleAppointments" | "googleJobs") {
  if (!userId) return false;
  const u = await db.user.findUnique({ where: { id: userId }, select: { googleAppointments: true, googleJobs: true } });
  return u ? !u[kind] : false;
}
const OFF = { syncState: "skipped", syncError: "They turned this off on My profile" };

async function removeFrom(ownerId: string | null, eventId: string | null) {
  if (!ownerId || !eventId) return;
  const rt = await tokenOf(ownerId);
  if (rt) await getCalendarClient().deleteEvent(rt, eventId);
}

export async function syncJobEvent(id: string) {
  const e = await db.jobEvent.findUnique({
    where: { id },
    include: { job: { select: { id: true, number: true, title: true, customer: { select: { name: true } }, property: true } } },
  });
  if (!e) return;
  try {
    const off = await switchedOff(e.userId, "googleJobs");
    if (e.googleEventId && e.googleEventOwnerId && (off || e.googleEventOwnerId !== e.userId)) {
      await removeFrom(e.googleEventOwnerId, e.googleEventId);
      await db.jobEvent.update({ where: { id }, data: { googleEventId: null, googleEventOwnerId: null } });
      e.googleEventId = null;
    }
    if (!e.userId) return void (await db.jobEvent.update({ where: { id }, data: { syncState: "skipped", syncError: "Nobody in charge" } }));
    if (off) return void (await db.jobEvent.update({ where: { id }, data: OFF }));
    const rt = await tokenOf(e.userId);
    if (!rt) return void (await db.jobEvent.update({ where: { id }, data: { syncState: "skipped", syncError: "They haven't connected Google Calendar" } }));
    const crew = e.crewIds.length ? await db.worker.findMany({ where: { id: { in: e.crewIds } }, select: { firstName: true, lastName: true } }) : [];
    const timed = Boolean(e.startTime) && e.startDate === e.endDate;
    const start = timed ? new Date(easternMidnight(e.startDate).getTime() + toMinutes(e.startTime) * 60_000) : easternMidnight(e.startDate);
    const end = timed ? new Date(e.endTime ? easternMidnight(e.startDate).getTime() + toMinutes(e.endTime) * 60_000 : start.getTime() + 3_600_000) : easternMidnight(addDaysYmd(e.endDate, 1));
    const eventId = await getCalendarClient().upsertEvent(rt, {
      eventId: e.googleEventId,
      summary: `${e.title || JOB_EVENT_LABEL[e.type]}: ${e.job.title} (${e.job.number})`,
      location: address(e.job.property),
      description: [
        e.job.customer ? `Customer: ${e.job.customer.name}` : "",
        !timed && e.startTime ? `Hours each day: ${e.startTime}${e.endTime ? `–${e.endTime}` : ""}` : "",
        crew.length ? `Crew: ${crew.map((c) => `${c.firstName} ${c.lastName}`.trim()).join(", ")}` : "",
        e.notes,
        `${appUrl()}/jobs/${e.job.id}?tab=schedule`,
      ].filter(Boolean).join("\n"),
      start,
      end,
      crmItem: `jobEvent:${e.id}`,
      ...(timed ? {} : { allDay: { startDate: e.startDate, endDate: addDaysYmd(e.endDate, 1) } }),
    });
    await db.jobEvent.update({ where: { id }, data: { googleEventId: eventId, googleEventOwnerId: e.userId, syncState: "synced", syncError: null } });
  } catch (err) {
    console.error("[bulldog gcal job event]", id, err);
    await db.jobEvent.update({ where: { id }, data: { syncState: "error", syncError: err instanceof Error ? err.message.slice(0, 300) : "Google Calendar error" } });
  }
}

export async function syncDealAppointment(id: string) {
  const d = await db.deal.findUnique({ where: { id }, include: { customer: { select: { name: true, phone: true } }, property: true } });
  if (!d) return;
  try {
    const owner = d.appointmentAt ? d.appointmentUserId : null;
    const off = await switchedOff(owner, "googleAppointments");
    if (d.googleEventId && d.googleEventOwnerId && (off || d.googleEventOwnerId !== owner)) {
      await removeFrom(d.googleEventOwnerId, d.googleEventId);
      await db.deal.update({ where: { id }, data: { googleEventId: null, googleEventOwnerId: null } });
      d.googleEventId = null;
    }
    if (!d.appointmentAt) return void (await db.deal.update({ where: { id }, data: { syncState: "none", syncError: null } }));
    if (!owner) return void (await db.deal.update({ where: { id }, data: { syncState: "skipped", syncError: "No salesperson picked" } }));
    if (off) return void (await db.deal.update({ where: { id }, data: OFF }));
    const rt = await tokenOf(owner);
    if (!rt) return void (await db.deal.update({ where: { id }, data: { syncState: "skipped", syncError: "They haven't connected Google Calendar" } }));
    const eventId = await getCalendarClient().upsertEvent(rt, {
      eventId: d.googleEventId,
      summary: `${d.appointmentType || "Appointment"}: ${d.customer.name}`,
      location: address(d.property),
      description: [d.title, d.customer.phone ? `Phone: ${d.customer.phone}` : "", `${appUrl()}/sales/${d.id}`].filter(Boolean).join("\n"),
      start: d.appointmentAt,
      end: d.appointmentEnd ?? new Date(d.appointmentAt.getTime() + 3_600_000),
      crmItem: `deal:${d.id}`,
    });
    await db.deal.update({ where: { id }, data: { googleEventId: eventId, googleEventOwnerId: owner, syncState: "synced", syncError: null } });
  } catch (err) {
    console.error("[bulldog gcal appointment]", id, err);
    await db.deal.update({ where: { id }, data: { syncState: "error", syncError: err instanceof Error ? err.message.slice(0, 300) : "Google Calendar error" } });
  }
}

/** A Bulldog appointment (Site Visit, Punch-Out…) in the assigned person's main Google Calendar. */
export async function syncAppointment(id: string) {
  const a = await db.appointment.findUnique({ where: { id }, include: { customer: { select: { name: true, phone: true } } } });
  if (!a) return;
  try {
    const off = await switchedOff(a.userId, "googleAppointments");
    if (a.googleEventId && a.googleEventOwnerId && (off || a.googleEventOwnerId !== a.userId)) {
      await removeFrom(a.googleEventOwnerId, a.googleEventId);
      await db.appointment.update({ where: { id }, data: { googleEventId: null, googleEventOwnerId: null } });
      a.googleEventId = null;
    }
    if (!a.userId) return void (await db.appointment.update({ where: { id }, data: { syncState: "skipped", syncError: "Nobody assigned" } }));
    if (off) return void (await db.appointment.update({ where: { id }, data: OFF }));
    const rt = await tokenOf(a.userId);
    if (!rt) return void (await db.appointment.update({ where: { id }, data: { syncState: "skipped", syncError: "They haven't connected Google Calendar" } }));
    const eventId = await getCalendarClient().upsertEvent(rt, {
      eventId: a.googleEventId,
      summary: `${a.type}: ${a.customer.name}`,
      location: [[a.street, a.unit].filter(Boolean).join(" "), a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      description: [a.customer.phone ? `Phone: ${a.customer.phone}` : "", a.details, `${appUrl()}/appointments/${a.id}`].filter(Boolean).join("\n"),
      start: a.start,
      end: a.end,
      crmItem: `appointment:${a.id}`,
    });
    await db.appointment.update({ where: { id }, data: { googleEventId: eventId, googleEventOwnerId: a.userId, syncState: "synced", syncError: null } });
  } catch (err) {
    console.error("[bulldog gcal appointment row]", id, err);
    await db.appointment.update({ where: { id }, data: { syncState: "error", syncError: err instanceof Error ? err.message.slice(0, 300) : "Google Calendar error" } });
  }
}

/** Removes Google copies of items that are being deleted (best effort; logged on failure). */
export async function removeGoogleCopies(rows: { googleEventId: string | null; googleEventOwnerId: string | null }[]) {
  for (const r of rows) {
    try {
      await removeFrom(r.googleEventOwnerId, r.googleEventId);
    } catch (err) {
      console.error("[bulldog gcal remove]", err);
    }
  }
}

/** Tick: retry pending and failed copies. */
export async function syncPendingBulldog(limit = 25) {
  const cutoff = new Date(Date.now() - 30_000);
  const [events, deals, appts] = await Promise.all([
    db.jobEvent.findMany({ where: { syncState: { in: ["pending", "error"] }, updatedAt: { lt: cutoff } }, select: { id: true }, take: limit }),
    db.deal.findMany({ where: { syncState: { in: ["pending", "error"] }, updatedAt: { lt: cutoff } }, select: { id: true }, take: limit }),
    db.appointment.findMany({ where: { syncState: { in: ["pending", "error"] }, updatedAt: { lt: cutoff } }, select: { id: true }, take: limit }),
  ]);
  for (const e of events) await syncJobEvent(e.id);
  for (const d of deals) await syncDealAppointment(d.id);
  for (const a of appts) await syncAppointment(a.id);
  return events.length + deals.length + appts.length;
}

/** After someone connects Google: queue their upcoming Bulldog items. */
export async function queueUpcomingFor(userId: string) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  await db.jobEvent.updateMany({ where: { userId, endDate: { gte: today } }, data: { syncState: "pending" } });
  await db.deal.updateMany({ where: { appointmentUserId: userId, appointmentAt: { gt: new Date() } }, data: { syncState: "pending" } });
  await db.appointment.updateMany({ where: { userId, start: { gt: new Date() } }, data: { syncState: "pending" } });
}

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
}
