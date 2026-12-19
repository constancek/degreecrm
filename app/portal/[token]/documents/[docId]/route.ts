import { privateFile } from "@/lib/server/office-route";
import { portalDocumentFile } from "@/lib/services/portal";

// A company document (insurance, warranty, W-9...) opened from the portal's Company Documents page.
export async function GET(_req: Request, { params }: RouteContext<"/portal/[token]/documents/[docId]">) {
  const { token, docId } = await params;
  const f = await portalDocumentFile(token, docId);
  if (!f) return new Response("Not found", { status: 404 });
  return privateFile(f.body, f.contentType, f.name);
}
