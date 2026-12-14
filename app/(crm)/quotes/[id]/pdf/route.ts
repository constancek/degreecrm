import { quotePdf } from "@/lib/server/quote-pdf";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { clientQuote, getQuote, quoteSignatureImage } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/quotes/[id]/pdf">) {
  return officeRoute(async (user) => {
    const { id } = await params;
    const q = await getQuote(user, id);
    const sig = await quoteSignatureImage(user, id);
    return privateFile(await quotePdf(clientQuote(q, { preview: true }), sig?.body), "application/pdf", `proposal-${q.number}.pdf`);
  });
}
