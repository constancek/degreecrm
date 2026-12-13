import { formatDateTime } from "@/lib/format";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { revealTin } from "@/lib/services/crew";
import { makePdf } from "@/lib/simple-pdf";
import { TAX_CLASSES, W9_CERTIFICATION, W9_CONSENT_NOTE } from "@/lib/w9";

/** Substitute Form W-9 with the full number, for the accountant. Owner only; logged. */
export async function GET(_req: Request, ctx: RouteContext<"/crew/[id]/w9">) {
  const { id } = await ctx.params;
  return officeRoute(async (user) => {
    const w = await revealTin(user, id, "Opened W-9 PDF with full");
    const pdf = await makePdf();
    pdf.heading("Form W-9 (substitute)", 18);
    pdf.text("Request for Taxpayer Identification Number and Certification. Same content as IRS Form W-9 (Rev. March 2024). Signed electronically.", { size: 9, color: [0.4, 0.4, 0.4] });
    pdf.rule();
    pdf.row("1. Name", w.legalName);
    pdf.row("2. Business name", w.businessName || "None");
    pdf.row("3. Tax classification", [TAX_CLASSES.find((t) => t.value === w.taxClass)?.label, w.llcClass && `(taxed as ${w.llcClass})`, w.otherClass].filter(Boolean).join(" "));
    pdf.row("4. Exemptions", `Exempt payee code: ${w.exemptPayeeCode || "none"}   FATCA code: ${w.fatcaCode || "none"}`);
    pdf.row("5. Address", w.street);
    pdf.row("6. City, state, ZIP", `${w.city}, ${w.state} ${w.zip}`);
    pdf.row(w.tinType === "ssn" ? "Part I. SSN or ITIN" : "Part I. EIN", w.tin);
    pdf.rule();
    pdf.heading("Part II. Certification", 12);
    W9_CERTIFICATION.forEach((line, i) => pdf.text(i === 2 && w.backupWithholding ? `[CROSSED OUT BY SIGNER: currently subject to backup withholding] ${line}` : line, { size: 9 }));
    pdf.text(W9_CONSENT_NOTE, { size: 8, color: [0.4, 0.4, 0.4] });
    pdf.signature(w.signatureName);
    pdf.text(`Signed electronically ${formatDateTime(w.signedAt)}, ${w.signedAt.getFullYear()} (Eastern)${w.signedIp ? `, IP ${w.signedIp}` : ""}`, { size: 8 });
    return privateFile(await pdf.bytes(), "application/pdf", `W-9 ${w.legalName}.pdf`);
  });
}
