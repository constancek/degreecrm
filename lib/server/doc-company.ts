import "server-only";
import { formatPhone } from "@/lib/phone";
import type { DocCompany } from "@/components/print/doc-parts";

/** A company row as printed on its invoices and proposals. */
export function docCompany(c: { id: string; name: string; legalName: string; phone: string; address: string; color: string; logoPath: string | null; logoVersion: number }): DocCompany {
  return {
    name: c.name,
    legalName: c.legalName,
    phone: c.phone ? formatPhone(c.phone) : "",
    address: c.address,
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#c62a2a",
    logo: c.logoPath ? `/brand/logo?company=${c.id}&v=${c.logoVersion}` : null,
  };
}
