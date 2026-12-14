import { documentPdf } from "@/lib/pdf";
import { privateFile } from "@/lib/server/office-route";
import { quoteByToken } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/q/[token]/pdf">) {
  const q = await quoteByToken((await params).token);
  if (!q) return new Response("Not found", { status: 404 });
  return privateFile(await documentPdf("quote", q.id), "application/pdf", `proposal-${q.number}.pdf`);
}
