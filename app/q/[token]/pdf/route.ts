import { quotePdf } from "@/lib/server/quote-pdf";
import { privateFile } from "@/lib/server/office-route";
import { clientQuote, quoteByToken, signatureImageByToken } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/q/[token]/pdf">) {
  const { token } = await params;
  const q = await quoteByToken(token);
  if (!q) return new Response("Not found", { status: 404 });
  const sig = await signatureImageByToken(token);
  return privateFile(await quotePdf(clientQuote(q), sig?.body), "application/pdf", `proposal-${q.number}.pdf`);
}
