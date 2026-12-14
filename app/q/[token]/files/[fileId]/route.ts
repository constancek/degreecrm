import { privateFile } from "@/lib/server/office-route";
import { quoteFileByToken } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/q/[token]/files/[fileId]">) {
  const { token, fileId } = await params;
  const r = await quoteFileByToken(token, fileId);
  if (!r?.blob) return new Response("Not found", { status: 404 });
  return privateFile(r.blob.body, r.file.contentType, r.file.name);
}
