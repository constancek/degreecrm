// A company's named calendars (Settings -> Calendars): "Sales appointments", "Crew A", "Inspections"…
// Schedule items and deal appointments go on one; the Job Schedule shows or hides each. Owner edits; archived ones
// stay on old items but aren't offered for new ones.

import { z } from "zod";
import { db } from "@/lib/db";
import { LABEL_COLORS } from "@/lib/job-label-colors";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

export async function listCompanyCalendars(actor: Actor, companyId: string, opts: { includeArchived?: boolean } = {}) {
  requireCompany(actor, companyId);
  return db.companyCalendar.findMany({
    where: { companyId, ...(opts.includeArchived ? {} : { active: true }) },
    orderBy: [{ active: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, color: true, active: true },
  });
}

const input = z.object({ name: z.string().trim().min(1, "Name the calendar").max(60), color: z.enum(LABEL_COLORS) });

export async function saveCompanyCalendar(actor: Actor, companyId: string, id: string | null, raw: z.input<typeof input>) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change calendars");
  requireCompany(actor, companyId);
  const { name, color } = input.parse(raw);
  const clash = await db.companyCalendar.findFirst({ where: { companyId, name: { equals: name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) } });
  if (clash) throw new ValidationError("There's already a calendar with that name");
  if (id) {
    const row = await db.companyCalendar.findFirst({ where: { id, companyId } });
    if (!row) throw new NotFoundError("Calendar not found");
    return db.companyCalendar.update({ where: { id }, data: { name, color } });
  }
  if ((await db.companyCalendar.count({ where: { companyId } })) >= 30) throw new ValidationError("Up to 30 calendars");
  const last = await db.companyCalendar.aggregate({ where: { companyId }, _max: { sortOrder: true } });
  return db.companyCalendar.create({ data: { companyId, name, color, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
}

export async function setCompanyCalendarActive(actor: Actor, companyId: string, id: string, active: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change calendars");
  requireCompany(actor, companyId);
  const row = await db.companyCalendar.findFirst({ where: { id, companyId } });
  if (!row) throw new NotFoundError("Calendar not found");
  await db.companyCalendar.update({ where: { id }, data: { active } });
}

/** A calendar id from a form: empty = none; otherwise one of this company's active calendars. */
export async function calendarIdFor(companyId: string, raw: string | null | undefined): Promise<string | null> {
  if (!raw) return null;
  const row = await db.companyCalendar.findFirst({ where: { id: raw, companyId }, select: { id: true, active: true } });
  if (!row) throw new ValidationError("Pick one of the company's calendars");
  return row.id;
}
