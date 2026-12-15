"use server";

import { ZodError } from "zod";
import { MAX_PHOTOS } from "@/lib/booking-form";
import { requestMeta } from "@/lib/server/request-meta";
import { ValidationError } from "@/lib/services/actor";
import { submitAppointmentRequest, type AppointmentRequestInput, type RequestPhoto } from "@/lib/services/booking-forms";
import { RateLimitedError } from "@/lib/services/intake";

const image = async (v: FormDataEntryValue | null) => (v instanceof File && v.size ? { type: v.type, bytes: Buffer.from(await v.arrayBuffer()) } : null);

/** A customer submits a Bulldog booking form (photos come already shrunk by the page). */
export async function submitRequestAction(slug: string, fd: FormData): Promise<{ error?: string; thankYouUrl?: string }> {
  const s = (k: string) => String(fd.get(k) ?? "");
  // Honeypot: real people never fill this in. Pretend it worked.
  if (s("company_website")) return {};
  try {
    const answers: Record<string, string[]> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("q:") && typeof v === "string") (answers[k.slice(2)] ??= []).push(v);
    const photos: RequestPhoto[] = [];
    for (let n = 0; n < MAX_PHOTOS; n++) {
      const [photo, thumb] = await Promise.all([image(fd.get(`photo${n}`)), image(fd.get(`thumb${n}`))]);
      if (photo && thumb) photos.push({ photo, thumb });
    }
    const input: AppointmentRequestInput = {
      clientId: s("clientId"),
      firstName: s("firstName"),
      lastName: s("lastName"),
      email: s("email"),
      phone: s("phone"),
      street: s("street"),
      unit: s("unit"),
      city: s("city"),
      state: s("state"),
      zip: s("zip"),
      details: s("details"),
      source: s("source"),
      preferredDate: s("preferredDate"),
      alternateDate: s("alternateDate"),
      times: fd.getAll("times").map(String) as AppointmentRequestInput["times"],
      answers,
      smsConsent: fd.get("smsConsent") === "on",
      accepted: fd.get("accepted") === "on",
    };
    const { ip } = await requestMeta();
    return await submitAppointmentRequest(slug, input, { ip, photos });
  } catch (err) {
    if (err instanceof ZodError) return { error: err.issues[0]?.message ?? "Please check the form" };
    if (err instanceof ValidationError || err instanceof RateLimitedError) return { error: err.message };
    console.error("[booking form]", err);
    return { error: "Something went wrong. Please call us." };
  }
}
