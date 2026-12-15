// My profile: the signed-in person's own details. Role, companies and sign-in stay with the owner (users.ts).

import { z } from "zod";
import { db } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { ForbiddenError, ValidationError, type Actor } from "./actor";
import { queueUpcomingFor } from "./bulldog-gcal";

const profileInput = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100),
  phone: z.string().trim().max(40),
  address: z.string().trim().max(300),
  emailSignature: z.string().trim().max(2000, "Keep the signature under 2,000 characters"),
  calendarView: z.enum(["month", "3day"]),
  googleAppointments: z.boolean(),
  googleJobs: z.boolean(),
});

function me(actor: Actor) {
  if (actor.kind !== "user") throw new ForbiddenError("Sign in first");
  return actor.id;
}

export async function myProfile(actor: Actor) {
  return db.user.findUniqueOrThrow({
    where: { id: me(actor) },
    select: { name: true, email: true, role: true, phone: true, address: true, emailSignature: true, calendarView: true, googleAppointments: true, googleJobs: true, googleRefreshToken: true, googleCalendarEmail: true },
  });
}

export async function saveProfile(actor: Actor, raw: z.input<typeof profileInput>) {
  const id = me(actor);
  const i = profileInput.parse(raw);
  const phone = i.phone ? normalizePhone(i.phone) : null;
  if (i.phone && !phone) throw new ValidationError("That phone number doesn't look right");
  const before = await db.user.findUniqueOrThrow({ where: { id }, select: { googleAppointments: true, googleJobs: true, googleRefreshToken: true } });
  await db.user.update({ where: { id }, data: { ...i, phone } });
  // A Google switch changed: the tick adds or takes away the upcoming copies.
  if (before.googleRefreshToken && (before.googleAppointments !== i.googleAppointments || before.googleJobs !== i.googleJobs)) await queueUpcomingFor(id);
}

/** "month" or "3day": what Appointments and Job schedule open on. */
export async function calendarViewOf(actor: Actor): Promise<"month" | "3day"> {
  if (actor.kind !== "user") return "month";
  const u = await db.user.findUnique({ where: { id: actor.id }, select: { calendarView: true } });
  return u?.calendarView === "3day" ? "3day" : "month";
}
