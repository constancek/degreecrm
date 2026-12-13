import { formatDateTime } from "@/lib/format";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { getAgreement } from "@/lib/services/crew";
import { makePdf } from "@/lib/simple-pdf";

export async function GET(_req: Request, ctx: RouteContext<"/crew/[id]/agreements/[agreementId]">) {
  const { id, agreementId } = await ctx.params;
  return officeRoute(async (user) => {
    const a = await getAgreement(user, id, agreementId);
    const pdf = await makePdf();
    for (const para of a.textSnapshot.split("\n\n")) pdf.text(para);
    pdf.signature(a.signatureName);
    pdf.text(`Signed electronically by ${a.signatureName} on ${formatDateTime(a.signedAt)}, ${a.signedAt.getFullYear()} (Eastern). Version ${a.version}.`, { size: 8 });
    if (a.signedIp || a.userAgent) pdf.text([a.signedIp && `IP ${a.signedIp}`, a.userAgent].filter(Boolean).join(", "), { size: 8, color: [0.4, 0.4, 0.4] });
    return privateFile(await pdf.bytes(), "application/pdf", `${a.company.shortName} agreement ${a.worker.firstName} ${a.worker.lastName}.pdf`);
  });
}
