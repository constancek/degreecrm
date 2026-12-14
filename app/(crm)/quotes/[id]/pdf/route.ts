import { documentPdf } from "@/lib/pdf";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { getQuote } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/quotes/[id]/pdf">) {
  return officeRoute(async (user) => {
    const q = await getQuote(user, (await params).id);
    return privateFile(await documentPdf("quote", q.id, { preview: true }), "application/pdf", `proposal-${q.number}.pdf`);
  });
}
