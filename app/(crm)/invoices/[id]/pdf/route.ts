import { documentPdf } from "@/lib/pdf";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { getInvoice } from "@/lib/services/invoices";

export async function GET(_req: Request, { params }: RouteContext<"/invoices/[id]/pdf">) {
  return officeRoute(async (user) => {
    const inv = await getInvoice(user, (await params).id);
    return privateFile(await documentPdf("invoice", inv.id, { preview: true }), "application/pdf", `${inv.number}.pdf`);
  });
}
