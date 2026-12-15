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

/** The contact type picked (built in, or one the owner added in Settings -> App defaults), else what `type` says. */
export function contactKindOf(c: { contactKind?: string | null; type: "residential" | "commercial" }): string {
  return c.contactKind || (c.type === "commercial" ? "company" : "homeowner");
}
export const contactKindLabel = (kind: string) => CONTACT_KIND_LABEL[kind as ContactKind] ?? kind;

/** Built-in types, then the owner's own. `keep` = a value already on the record. */
export const contactKindOptions = (own: string[] = [], keep = "") => [...new Set([...CONTACT_KINDS, ...own, ...(keep ? [keep] : [])])].map((value) => ({ value, label: contactKindLabel(value) }));
