// Bulldog's public booking forms (DripJobs "Booking Form"): choices, question shapes and the code to paste on a
// website. Pure: shared by the owner's editor, the customer's form and the service.

import { z } from "zod";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
/** Monday first, as the settings list shows them. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const TIMES_OF_DAY = { anytime: "Anytime", morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;
export type TimeOfDay = keyof typeof TIMES_OF_DAY;
export const TIME_KEYS = Object.keys(TIMES_OF_DAY) as [TimeOfDay, ...TimeOfDay[]];

export const QUESTION_TYPES = { short: "Short Answer", checkboxes: "Checkboxes", dropdown: "Dropdown" } as const;
export type QuestionType = keyof typeof QUESTION_TYPES;

export const questionSchema = z
  .object({
    id: z.string().regex(/^[\w-]{4,40}$/),
    prompt: z.string().trim().min(1, "Write the question").max(300),
    type: z.enum(["short", "checkboxes", "dropdown"]),
    required: z.boolean(),
    choices: z.array(z.string().trim().min(1).max(120)).max(30, "Up to 30 choices"),
  })
  .refine((q) => q.type === "short" || q.choices.length >= 2, "Add at least two choices");
export type BookingQuestion = z.infer<typeof questionSchema>;

/** Stored questions; anything broken is dropped rather than breaking the public page. */
export function questionsOf(raw: unknown): BookingQuestion[] {
  return (Array.isArray(raw) ? raw : []).flatMap((q) => {
    const r = questionSchema.safeParse(q);
    return r.success ? [r.data] : [];
  });
}

export const DEFAULT_TITLE = "Appointment Request";
export const DEFAULT_DESCRIPTION = "Fill out the form below to request an appointment with us. We will contact you to confirm the appointment.";
export const DEFAULT_PHOTOS_LABEL = "Please add a few photos of your project";

export const MAX_PHOTOS = 5;
/** All photos of one request together; the server takes 4 MB per submit. */
export const MAX_PHOTO_BYTES = 3.5 * 1024 * 1024;

export const isOpenDay = (ymd: string, days: number[]) => days.includes(new Date(`${ymd}T12:00:00Z`).getUTCDay());

/** "Monday, Tuesday and Friday" */
export function daysText(days: number[]) {
  const names = DAY_ORDER.filter((d) => days.includes(d)).map((d) => WEEKDAYS[d]);
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "Kitchen Remodel Estimate" -> "kitchen-remodel-estimate" */
export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/, "");

export const embedCode = (url: string) => `<iframe src="${url}?embed=1" width="100%" height="1400" frameborder="0" style="border:none;" title="Request an appointment"></iframe>`;
export const buttonCode = (url: string) =>
  `<a href="${url}" style="display:inline-block;background:#b91c1c;color:#fff;padding:12px 28px;border-radius:4px;text-decoration:none;font-family:sans-serif;font-weight:600;font-size:15px;">Book Now</a>`;
