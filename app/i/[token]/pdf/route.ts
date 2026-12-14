import { documentPdf } from "@/lib/pdf";
import { privateFile } from "@/lib/server/office-route";
import { invoiceByToken } from "@/lib/services/invoices";

export async function GET(_req: Request, { params }: RouteContext<"/i/[token]/pdf">) {
  const inv = await invoiceByToken((await params).token);
  if (!inv) return new Response("Not found", { status: 404 });
  return privateFile(await documentPdf("invoice", inv.id), "application/pdf", `${inv.number}.pdf`);
}
