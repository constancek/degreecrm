// How a company's documents and proposal page look: PDF options, brand links, proposal page settings.
// Pure (no database): the settings screens, the print pages and the customer page all read these the same way.
// Stored as JSON on Company (docStyle, socials, proposalPage); anything missing or wrong falls back to the default.

import { z } from "zod";

export const DOC_FONTS = {
  default: { label: "Default", css: "" },
  arial: { label: "Arial", css: "Arial, Helvetica, sans-serif" },
  georgia: { label: "Georgia", css: "Georgia, 'Times New Roman', serif" },
  times: { label: "Times New Roman", css: "'Times New Roman', Times, serif" },
  trebuchet: { label: "Trebuchet", css: "'Trebuchet MS', Helvetica, sans-serif" },
  verdana: { label: "Verdana", css: "Verdana, Geneva, sans-serif" },
  courier: { label: "Courier", css: "'Courier New', Courier, monospace" },
  comicsans: { label: "Comic Sans", css: "'Comic Sans MS', 'Comic Sans', cursive" },
} as const;
export type DocFont = keyof typeof DOC_FONTS;
/** The PDFs' main colour; "default" = the company's own colour (Settings -> Company). */
export const DOC_COLORS = {
  default: { label: "Company color", hex: "" },
  blue: { label: "Blue", hex: "#1f5fa8" },
  gray: { label: "Gray", hex: "#4b5563" },
  sandstone: { label: "Sandstone", hex: "#8a6d3b" },
} as const;
export type DocColor = keyof typeof DOC_COLORS;
export const LOGO_SIZES = { small: { label: "Small", px: 56 }, medium: { label: "Medium", px: 88 }, large: { label: "Large", px: 120 } } as const;
export const FOOTER_SIZES = { normal: { label: "Normal", pt: 9 }, small: { label: "Small", pt: 8 }, xsmall: { label: "Extra small", pt: 7 } } as const;

const on = z.boolean().catch(true);
const columns = z.object({ note: on, qty: on, price: on, subtotal: on, tax: on }).catch({ note: true, qty: true, price: true, subtotal: true, tax: true });

const off = z.boolean().catch(false);
/** What the crew's work order shows. The last three are off until the owner turns them on. */
const workOrderSchema = z.object({ address: on, phone: on, number: on, description: on, instructions: on, quantity: on, crewNote: on, checklist: on, clientNote: off, jobFields: off, customerFields: off });
export type WorkOrderShow = z.infer<typeof workOrderSchema>;
export const WORK_ORDER_SHOW: Record<keyof WorkOrderShow, string> = {
  address: "Customer address",
  phone: "Customer phone (office copy only)",
  number: "Job number",
  description: "Line descriptions",
  instructions: "Job notes (office copy only)",
  quantity: "Quantity",
  crewNote: "Crew note",
  checklist: "Checklist",
  clientNote: "The proposal's note to the customer",
  jobFields: "Custom job fields",
  customerFields: "Custom customer fields (office copy only)",
};

const docStyleSchema = z.object({
  color: z.enum(Object.keys(DOC_COLORS) as [DocColor, ...DocColor[]]).catch("default"),
  font: z.enum(Object.keys(DOC_FONTS) as [DocFont, ...DocFont[]]).catch("default"),
  logoSize: z.enum(["small", "medium", "large"]).catch("medium"),
  footerSize: z.enum(["normal", "small", "xsmall"]).catch("normal"),
  quote: z
    .object({ columns, signatureLine: on, links: on })
    .catch({ columns: { note: true, qty: true, price: true, subtotal: true, tax: true }, signatureLine: true, links: true }),
  invoice: z
    .object({ columns, payLink: on, links: on, openInvoices: z.boolean().catch(false) })
    .catch({ columns: { note: true, qty: true, price: true, subtotal: true, tax: true }, payLink: true, links: true, openInvoices: false }),
  workOrder: workOrderSchema.catch(() => workOrderSchema.parse({})),
});
export type DocStyle = z.infer<typeof docStyleSchema>;
export type DocColumns = DocStyle["quote"]["columns"];
export const docStyleOf = (raw: unknown): DocStyle => docStyleSchema.parse(raw && typeof raw === "object" ? raw : {});
export const docStyleInput = docStyleSchema;

export const SOCIALS = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn", x: "X (Twitter)" } as const;
export type Socials = Record<keyof typeof SOCIALS, string>;
const url = z.string().trim().max(500).catch("");
const socialsSchema = z.object({ facebook: url, instagram: url, linkedin: url, x: url });
export const socialsOf = (raw: unknown): Socials => socialsSchema.parse(raw && typeof raw === "object" ? raw : {});

/** Sections of the customer's proposal page the owner can reorder (hero, investment and terms stay where they are). */
export const PROPOSAL_SECTIONS = {
  trust: { label: "Trust builders", hint: "Three credibility highlights" },
  note: { label: "Note to the customer", hint: "Skipped when the proposal has no note" },
  about: { label: "About us", hint: "Your company story" },
  packages: { label: "Packages", hint: "The package choices" },
  lines: { label: "Line items", hint: "Line items and optional add-ons" },
  media: { label: "Photos and files", hint: "Files shared with the customer" },
  sections: { label: "Custom sections", hint: "This proposal's own sections" },
  video: { label: "Video", hint: "The proposal's linked video" },
  documents: { label: "Company documents", hint: "Insurance, warranty, W-9 and more" },
} as const;
export type ProposalSection = keyof typeof PROPOSAL_SECTIONS;
export const DEFAULT_SECTION_ORDER = Object.keys(PROPOSAL_SECTIONS) as ProposalSection[];

export const TRUST_ICONS = {
  award: "Award",
  people: "People",
  shield: "Shield",
  star: "Star",
  trophy: "Trophy",
  thumbs: "Thumbs up",
  heart: "Heart",
  tools: "Tools",
  clock: "Clock",
  gem: "Gem",
  check: "Check",
  building: "Building",
  bolt: "Lightning",
  eye: "Eye",
  hammer: "Hammer",
} as const;
export type TrustIcon = keyof typeof TRUST_ICONS;

const text = (max: number) => z.string().trim().max(max).catch("");
const trustSchema = z.object({ icon: z.enum(Object.keys(TRUST_ICONS) as [TrustIcon, ...TrustIcon[]]).nullable().catch(null), title: text(80), description: text(300) });
const DISPLAY_FLAGS = ["quantityOnly", "hideTotal", "hideTopDeposit", "hideBottomDeposit", "allowReject", "allowChanges", "showSchedule", "showSchedulePct", "countersign"] as const;
export type DisplayFlag = (typeof DISPLAY_FLAGS)[number];
export const DISPLAY_FLAG_LABEL: Record<DisplayFlag, string> = {
  quantityOnly: "Line item quantity only",
  hideTotal: "Hide bottom proposal total",
  hideTopDeposit: "Hide top proposal deposit",
  hideBottomDeposit: "Hide bottom proposal deposit",
  allowReject: "Allow customer proposal rejection",
  allowChanges: "Allow customer change requests",
  showSchedule: "Show payment schedule",
  showSchedulePct: "Show schedule percentages",
  countersign: "Countersign approved proposals",
};

/** Same as the Quote columns' database defaults: customers may decline and ask for changes unless the owner says not. */
const FLAG_DEFAULT: Record<DisplayFlag, boolean> = { quantityOnly: false, hideTotal: false, hideTopDeposit: false, hideBottomDeposit: false, allowReject: true, allowChanges: true, showSchedule: false, showSchedulePct: false, countersign: false };

const proposalPageSchema = z.object({
  order: z
    .array(z.string())
    .catch([])
    .transform((xs) => {
      const known = xs.filter((x): x is ProposalSection => x in PROPOSAL_SECTIONS);
      const uniq = [...new Set(known)];
      return [...uniq, ...DEFAULT_SECTION_ORDER.filter((x) => !uniq.includes(x))];
    }),
  about: z.object({ on: z.boolean().catch(false), heading: text(120), body: text(10_000) }).catch({ on: false, heading: "", body: "" }),
  trust: z.array(trustSchema).catch([]).transform((xs) => [0, 1, 2].map((i) => xs[i] ?? { icon: null, title: "", description: "" })),
  proof: z.object({ projects: text(20), years: text(20), rating: text(20) }).catch({ projects: "", years: "", rating: "" }),
  /** Starting switches for new proposals. */
  defaults: z.object(Object.fromEntries(DISPLAY_FLAGS.map((k) => [k, z.boolean().catch(FLAG_DEFAULT[k])])) as Record<DisplayFlag, z.ZodCatch<z.ZodBoolean>>).catch({ ...FLAG_DEFAULT }),
});
export type ProposalPage = z.infer<typeof proposalPageSchema>;
export const proposalPageOf = (raw: unknown): ProposalPage => proposalPageSchema.parse(raw && typeof raw === "object" ? raw : {});
export const DISPLAY_FLAG_KEYS = DISPLAY_FLAGS;

/** Trust builders show only when all three are filled in; the social proof banner only when all three numbers are. */
export const trustReady = (p: ProposalPage) => p.trust.every((t) => t.icon && t.title && t.description);
export const proofReady = (p: ProposalPage) => Boolean(p.proof.projects && p.proof.years && p.proof.rating);

export const DOCUMENT_CATEGORIES = { insurance: "Insurance", warranty: "Warranty", workers_comp: "Workers' comp", license: "License information", w9: "W-9 information", misc: "Other documents" } as const;
export const documentCategoryLabel = (c: string) => (DOCUMENT_CATEGORIES as Record<string, string>)[c] ?? c;

/** A YouTube / Vimeo / Loom share link as an embeddable player URL; null when it isn't one of those. */
export function videoEmbedUrl(link: string): string | null {
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "");
  if (host === "youtube.com" || host === "m.youtube.com") {
    const id = u.pathname.startsWith("/shorts/") ? u.pathname.split("/")[2] : u.searchParams.get("v");
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "youtu.be") {
    const id = u.pathname.slice(1);
    return /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "vimeo.com") {
    const id = u.pathname.split("/")[1];
    return /^\d{5,12}$/.test(id ?? "") ? `https://player.vimeo.com/video/${id}` : null;
  }
  if (host === "loom.com") {
    const id = u.pathname.split("/")[2];
    return u.pathname.startsWith("/share/") && /^[\da-f]{20,40}$/.test(id ?? "") ? `https://www.loom.com/embed/${id}` : null;
  }
  return null;
}

/** What the customer's proposal page needs from the company's look (built on the server, plain data). */
export type ProposalBrand = {
  logo: string | null;
  hero: string | null;
  aboutPhoto: string | null;
  order: ProposalSection[];
  about: { heading: string; body: string } | null;
  trust: { icon: TrustIcon; title: string; description: string }[] | null;
  proof: { projects: string; years: string; rating: string } | null;
  documents: { id: string; name: string; category: string; href: string }[];
  links: { label: string; href: string }[];
  reviewUrl: string;
};

/** The brand block for a proposal page; `docHref` builds each company document's link. */
export function proposalBrand(look: { website: string; reviewUrl: string; socials: Socials; page: ProposalPage; hero: string | null; aboutPhoto: string | null }, logo: string | null, documents: { id: string; name: string; category: string }[], docHref: (id: string) => string): ProposalBrand {
  const p = look.page;
  const links: { label: string; href: string }[] = [];
  if (look.website) links.push({ label: "Visit website", href: look.website });
  for (const [k, label] of Object.entries(SOCIALS) as [keyof Socials, string][]) if (look.socials[k]) links.push({ label, href: look.socials[k] });
  return {
    logo,
    hero: look.hero,
    aboutPhoto: look.aboutPhoto,
    order: p.order,
    about: p.about.on && p.about.body ? { heading: p.about.heading || "About us", body: p.about.body } : null,
    trust: trustReady(p) ? p.trust.map((t) => ({ icon: t.icon!, title: t.title, description: t.description })) : null,
    proof: proofReady(p) ? p.proof : null,
    documents: documents.map((d) => ({ ...d, href: docHref(d.id) })),
    links,
    reviewUrl: look.reviewUrl,
  };
}
