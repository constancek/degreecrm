import { documentPdf } from "@/lib/pdf";
import { privateFile } from "@/lib/server/office-route";
import { statementByToken } from "@/lib/services/statements";

export async function GET(_req: Request, { params }: RouteContext<"/s/[token]/pdf">) {
  const st = await statementByToken((await params).token);
  if (!st) return new Response("Not found", { status: 404 });
  return privateFile(await documentPdf("statement", st.id), "application/pdf", `Statement ${st.asOf}.pdf`);
}
