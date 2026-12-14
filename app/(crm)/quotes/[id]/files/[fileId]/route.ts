import { officeRoute, privateFile } from "@/lib/server/office-route";
import { quoteFile } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/quotes/[id]/files/[fileId]">) {
  return officeRoute(async (user) => {
    const { id, fileId } = await params;
    const r = await quoteFile(user, id, fileId);
    if (!r.blob) return new Response("Not found", { status: 404 });
    return privateFile(r.blob.body, r.file.contentType, r.file.name);
  });
}
