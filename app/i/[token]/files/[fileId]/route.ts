import { privateFile } from "@/lib/server/office-route";
import { invoiceFileByToken } from "@/lib/services/invoices";

export async function GET(_req: Request, { params }: RouteContext<"/i/[token]/files/[fileId]">) {
  const { token, fileId } = await params;
  const r = await invoiceFileByToken(token, fileId);
  if (!r?.blob) return new Response("Not found", { status: 404 });
  return privateFile(r.blob.body, r.file.contentType, r.file.name);
}
