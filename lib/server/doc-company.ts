import "server-only";
import { formatPhone } from "@/lib/phone";
import type { DocCompany, DocLook } from "@/components/print/doc-parts";
import { DOC_COLORS, DOC_FONTS, FOOTER_SIZES, LOGO_SIZES, SOCIALS, type DocStyle, type Socials } from "@/lib/company-look";

/** A company row as printed on its invoices and proposals. */
export function docCompany(c: { id: string; name: string; legalName: string; phone: string; address: string; licenseNumber: string; color: string; logoPath: string | null; logoVersion: number }): DocCompany {
  return {
    name: c.name,
    legalName: c.legalName,
    phone: c.phone ? formatPhone(c.phone) : "",
    address: c.address,
    license: c.licenseNumber,
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#c62a2a",
    logo: c.logoPath ? `/brand/logo?company=${c.id}&v=${c.logoVersion}` : null,
  };
}

/** The PDF's main colour: the one picked in PDF options, else the company's. */
export const docAccent = (style: DocStyle, company: DocCompany) => DOC_COLORS[style.color].hex || company.color;

/** The PDF options as CSS values for <Doc look>. */
export function docLook(style: DocStyle): DocLook {
  return { font: DOC_FONTS[style.font].css, logoPx: LOGO_SIZES[style.logoSize].px, footerPt: FOOTER_SIZES[style.footerSize].pt };
}

/** Website and social links for the PDF footer, when the company has them and the option is on. */
export function docLinks(look: { website: string; socials: Socials }) {
  const out: { label: string; href: string }[] = [];
  if (look.website) out.push({ label: look.website.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""), href: look.website });
  for (const [k, label] of Object.entries(SOCIALS) as [keyof Socials, string][]) if (look.socials[k]) out.push({ label, href: look.socials[k] });
  return out;
}
