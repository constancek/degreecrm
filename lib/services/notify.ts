// Staff notifications (DripJobs Settings -> Notifications): when a customer does something (opens or accepts a
// proposal, pays, texts...), the people of that company hear about it the way each of them chose: in the bell, by
// email, by text. The owner can switch an event off for the whole company. Emails and texts respect test mode.

import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { getEmailClient } from "@/lib/integrations/email";
import { DEFAULT_PREF, NOTIFY_EVENTS, NOTIFY_EVENT_KEYS, eventOfType, type NotifyEvent } from "@/lib/notify-events";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";
import { blockedReason, sendTextAs } from "./messaging";

/** Called by recordActivity inside its transaction: queues the notification if the type is an event. */
export async function queueNotification(tx: Tx, activity: { id: string; type: string }) {
  if (!eventOfType(activity.type)) return;
  await tx.outboxEvent.create({ data: { channel: "notify", payload: { activityId: activity.id } as Prisma.InputJsonValue } });
}

function hrefOf(a: { leadId: string | null; quoteId: string | null; changeOrderId: string | null; dealId: string | null; jobId: string | null }) {
  if (a.changeOrderId) return `/change-orders/${a.changeOrderId}`;
  if (a.quoteId) return `/quotes/${a.quoteId}`;
  if (a.leadId) return `/leads/${a.leadId}`;
  if (a.dealId) return `/sales/${a.dealId}`;
  if (a.jobId) return `/jobs/${a.jobId}`;
  return "";
}

/** The outbox step: emails and texts the people who asked for them. One person's failure doesn't stop the others. */
export async function deliverNotification(activityId: string) {
  const a = await db.activity.findUnique({ where: { id: activityId }, include: { job: { select: { companyId: true } }, deal: { select: { companyId: true } } } });
  if (!a) return { sent: 0 };
  const event = eventOfType(a.type);
  if (!event) return { sent: 0 };
  const companyId = a.job?.companyId ?? a.deal?.companyId ?? (a.leadId ? (await db.company.findFirst({ where: { kind: "service" }, select: { id: true } }))?.id : null);
  if (!companyId) return { sent: 0 };
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (company.notifyOff.includes(event)) return { sent: 0 };

  const people = await db.user.findMany({
    where: { active: true, role: { not: "tech" }, ...(a.userId ? { id: { not: a.userId } } : {}), OR: [{ role: "owner" }, { companyIds: { has: companyId } }] },
    include: { notifyPrefs: { where: { event } } },
  });
  const label = NOTIFY_EVENTS[event].label;
  const link = `${appUrl()}${hrefOf(a)}`;
  const text = `${company.shortName}: ${label}. ${a.body ?? ""}`.trim();
  const email = getEmailClient();
  let sent = 0;
  for (const p of people) {
    const pref = p.notifyPrefs[0] ?? DEFAULT_PREF;
    if (pref.email && p.email && email && !blockedReason(company, "email", p.email)) {
      try {
        await email.send({ to: p.email, subject: `${label}: ${company.shortName}`, text: `${a.body ?? label}\n\n${link}\n\nChange what you get in Settings -> Notifications.` });
        sent++;
      } catch (e) {
        console.error("[notify email]", e);
      }
    }
    if (pref.text && p.phone && !blockedReason(company, "sms", p.phone)) {
      try {
        await sendTextAs(company, { to: p.phone, content: `${text} ${link}` });
        sent++;
      } catch (e) {
        console.error("[notify text]", e);
      }
    }
  }
  return { sent };
}

// ---------- settings ----------

/** This person's choices for every event, plus which events the company has switched off. */
export async function notifySettings(actor: Actor, companyId: string) {
  if (actor.kind !== "user") throw new ForbiddenError("Sign in first");
  requireCompany(actor, companyId);
  const [prefs, company, me] = await Promise.all([
    db.notifyPref.findMany({ where: { userId: actor.id } }),
    db.company.findUniqueOrThrow({ where: { id: companyId }, select: { notifyOff: true, shortName: true } }),
    db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { email: true, phone: true } }),
  ]);
  return {
    company: company.shortName,
    email: me.email,
    phone: me.phone,
    events: NOTIFY_EVENT_KEYS.map((k) => {
      const p = prefs.find((x) => x.event === k);
      return { key: k, label: NOTIFY_EVENTS[k].label, help: NOTIFY_EVENTS[k].help, companyOn: !company.notifyOff.includes(k), inApp: p?.inApp ?? DEFAULT_PREF.inApp, email: p?.email ?? DEFAULT_PREF.email, text: p?.text ?? DEFAULT_PREF.text };
    }),
  };
}

const prefsInput = z.array(z.object({ event: z.enum(NOTIFY_EVENT_KEYS as [NotifyEvent, ...NotifyEvent[]]), inApp: z.boolean(), email: z.boolean(), text: z.boolean() })).max(NOTIFY_EVENT_KEYS.length);

/** Saves how this person hears about each event. Texts need a phone number on their login. */
export async function saveNotifyPrefs(actor: Actor, raw: z.input<typeof prefsInput>) {
  if (actor.kind !== "user") throw new ForbiddenError("Sign in first");
  const prefs = prefsInput.parse(raw);
  if (prefs.some((p) => p.text)) {
    const me = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { phone: true } });
    if (!me.phone) throw new ValidationError("Add your mobile number (Settings -> Team and logins) to get texts");
  }
  await db.$transaction(prefs.map((p) => db.notifyPref.upsert({ where: { userId_event: { userId: actor.id, event: p.event } }, create: { userId: actor.id, ...p }, update: { inApp: p.inApp, email: p.email, text: p.text } })));
}

/** Owner: which events are on for the whole company (DripJobs' switches). */
export async function setCompanyNotify(actor: Actor, companyId: string, on: string[]) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes this");
  requireCompany(actor, companyId);
  const off = NOTIFY_EVENT_KEYS.filter((k) => !on.includes(k));
  await db.company.update({ where: { id: companyId }, data: { notifyOff: off } });
}

/** Activity types the bell should leave out for this person (their own "in app" switches). */
export async function bellExclusions(userId: string) {
  const off = await db.notifyPref.findMany({ where: { userId, inApp: false }, select: { event: true } });
  return off.flatMap((o) => [...(NOTIFY_EVENTS[o.event as NotifyEvent]?.types ?? [])]);
}
