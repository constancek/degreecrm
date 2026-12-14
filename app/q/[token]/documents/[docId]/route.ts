import { privateFile } from "@/lib/server/office-route";
import { companyDocumentFile } from "@/lib/services/company-look";
import { quoteByToken } from "@/lib/services/quotes";

// A company document (insurance, warranty, W-9...) linked from the customer's proposal page.
export async function GET(_req: Request, { params }: RouteContext<"/q/[token]/documents/[docId]">) {
  const { token, docId } = await params;
  const q = await quoteByToken(token);
  if (!q) return new Response("Not found", { status: 404 });
  const f = await companyDocumentFile(docId, q.companyId);
  if (!f) return new Response("Not found", { status: 404 });
  return privateFile(f.body, f.contentType, f.name);
}
