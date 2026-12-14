import { privateFile } from "@/lib/server/office-route";
import { workOrderFileByToken } from "@/lib/services/job-extras";

export async function GET(_req: Request, { params }: RouteContext<"/wo/[token]/files/[fileId]">) {
  const { token, fileId } = await params;
  const r = await workOrderFileByToken(token, fileId);
  if (!r?.blob) return new Response("Not found", { status: 404 });
  return privateFile(r.blob.body, r.file.contentType, r.file.name);
}
