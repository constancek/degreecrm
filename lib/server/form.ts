import "server-only";
import { z } from "zod";
import { parseDollars } from "@/lib/money";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/services/actor";

/** `conflicts`: clashes to show with a "Save anyway" (see FormDialog); the form then sends force=1. */
export type FormResult = { error?: string; ok?: string; conflicts?: string[] } | undefined;

/** What to show for a failed action. Only our own messages reach the browser. */
export function message(err: unknown): string {
  if (err instanceof z.ZodError) return err.issues[0]?.message ?? "Please check the form";
  if (err instanceof ValidationError || err instanceof ForbiddenError || err instanceof NotFoundError) return err.message;
  console.error(err);
  return "Something went wrong. Please try again.";
}

/** Dollar field → cents; blank is 0. */
export function dollars(fd: FormData, key: string, label: string): number {
  const raw = String(fd.get(key) ?? "").trim();
  if (!raw) return 0;
  const cents = parseDollars(raw);
  if (cents == null) throw new ValidationError(`${label} isn't a dollar amount`);
  return cents;
}

/** Like dollars(), but a leading minus is allowed: a credit or promo line ("-1,200"). */
export function signedDollars(fd: FormData, key: string, label: string): number {
  const raw = String(fd.get(key) ?? "").trim();
  if (!raw) return 0;
  const neg = raw.startsWith("-");
  const cents = parseDollars(neg ? raw.slice(1) : raw);
  if (cents == null) throw new ValidationError(`${label} isn't a dollar amount`);
  return neg ? -cents : cents;
}
