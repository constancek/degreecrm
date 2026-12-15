// Where a customer came from, and what kind of contact they are. Pure: client components use these too.

/** The lead source as older imports wrote it into the notes ("Lead source: Website"). */
export function leadSourceOf(notes: string | null | undefined): string {
  return notes?.match(/^Lead source: (.+)$/m)?.[1].trim() ?? "";
}

/** The lead source column, else the old notes line. */
export function customerSource(c: { leadSource?: string | null; notes?: string | null }): string {
  return c.leadSource || leadSourceOf(c.notes);
}

export const CONTACT_KINDS = ["homeowner", "builder", "company", "other"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];
export const CONTACT_KIND_LABEL: Record<ContactKind, string> = { homeowner: "Homeowner", builder: "Builder", company: "Company", other: "Other" };

/** The contact type picked, else what `type` says (a business customer is a Company). */
export function contactKindOf(c: { contactKind?: string | null; type: "residential" | "commercial" }): ContactKind {
  return (CONTACT_KINDS as readonly string[]).includes(c.contactKind ?? "") ? (c.contactKind as ContactKind) : c.type === "commercial" ? "company" : "homeowner";
}
