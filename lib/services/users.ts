import { z } from "zod";
import { db } from "@/lib/db";
import { allowedEmails, ownerEmail } from "@/lib/env";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";

/**
 * Who may sign in: OWNER_EMAIL, anyone in ALLOWED_EMAILS, or an active User row the owner added.
 * A deactivated User row blocks sign-in even if the email is in ALLOWED_EMAILS.
 */
export async function isAllowedToSignIn(rawEmail: string | null | undefined): Promise<boolean> {
  const email = rawEmail?.trim().toLowerCase();
  if (!email) return false;
  const user = await db.user.findUnique({ where: { email } });
  if (user) return user.active;
  return email === ownerEmail() || allowedEmails().includes(email);
}

/** Creates or refreshes the staff row on sign-in. OWNER_EMAIL always gets role owner. */
export async function upsertStaffUser(input: { email: string; name?: string | null; image?: string | null }) {
  const email = input.email.trim().toLowerCase();
  const isOwnerEmail = email === ownerEmail();
  return db.user.upsert({
    where: { email },
    create: {
      email,
      name: input.name || email.split("@")[0],
      image: input.image ?? null,
      role: isOwnerEmail ? "owner" : "tech",
      lastLoginAt: new Date(),
    },
    update: {
      image: input.image ?? undefined,
      lastLoginAt: new Date(),
      ...(isOwnerEmail ? { role: "owner" as const } : {}),
    },
  });
}

/** People who can be given leads and visits. Office staff can't. */
export async function listFieldStaff() {
  return db.user.findMany({ where: { active: true, role: { not: "office" } }, orderBy: [{ role: "asc" }, { name: "asc" }] });
}

/** Everyone, turned off or not, for Settings -> Team. */
export async function listTeam(actor: Actor) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can see the team");
  return db.user.findMany({ orderBy: [{ active: "desc" }, { role: "asc" }, { name: "asc" }] });
}

const accessInput = z
  .object({ role: z.enum(["tech", "office"]), companyIds: z.array(z.string()).max(20) })
  .refine((v) => v.role === "tech" || v.companyIds.length > 0, { message: "Pick at least one company for office staff", path: ["companyIds"] });
export type StaffAccess = z.input<typeof accessInput>;

async function checkAccess(raw: StaffAccess) {
  const input = accessInput.parse(raw);
  // Techs only ever work Degree's visits.
  if (input.role === "tech") return { role: input.role, companyIds: ["degree"] };
  const found = await db.company.count({ where: { id: { in: input.companyIds } } });
  if (found !== new Set(input.companyIds).size) throw new ValidationError("Pick a company");
  return { role: input.role, companyIds: [...new Set(input.companyIds)] };
}

/**
 * Owner adds someone by Google address: an active User row lets them sign in (no ALLOWED_EMAILS change).
 * Re-adding someone who was turned off turns them back on, with the access picked now.
 */
export async function addStaff(actor: Actor, input: { name: string; email: string } & StaffAccess) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can add people");
  const parsed = z
    .object({ name: z.string().trim().min(1, "Enter their name").max(100), email: z.string().trim().toLowerCase().email("Enter a valid email address") })
    .parse(input);
  const access = await checkAccess({ role: input.role, companyIds: input.companyIds });
  if (parsed.email === ownerEmail()) throw new ValidationError("That's the owner's address");
  const existing = await db.user.findUnique({ where: { email: parsed.email } });
  if (existing?.role === "owner") throw new ValidationError("That address is already the owner");
  return existing
    ? db.user.update({ where: { id: existing.id }, data: { name: parsed.name, active: true, ...access } })
    : db.user.create({ data: { email: parsed.email, name: parsed.name, ...access } });
}
export const addTech = (actor: Actor, input: { name: string; email: string }) => addStaff(actor, { ...input, role: "tech", companyIds: [] });

/** Changes what someone can do, or turns their sign-in off. Takes effect on their next click. */
export async function updateStaff(actor: Actor, id: string, input: StaffAccess & { active: boolean }) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change the team");
  const user = await db.user.findUnique({ where: { id } });
  if (!user) throw new NotFoundError("Person not found");
  if (user.role === "owner") throw new ValidationError("The owner's access can't be changed here");
  const access = await checkAccess({ role: input.role, companyIds: input.companyIds });
  const updated = await db.user.update({ where: { id }, data: { ...access, active: input.active } });
  const stopsVisits = !input.active || access.role === "office";
  const openVisits = stopsVisits ? await db.visit.count({ where: { techId: id, status: { in: ["scheduled", "en_route", "in_progress"] } } }) : 0;
  return { user: updated, openVisits };
}
