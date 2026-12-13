import { officeRoute, privateFile } from "@/lib/server/office-route";
import { readWorkerFile } from "@/lib/services/crew";

export async function GET(_req: Request, ctx: RouteContext<"/crew/files/[docId]">) {
  const { docId } = await ctx.params;
  return officeRoute(async (user) => {
    const f = await readWorkerFile(user, docId);
    return privateFile(f.body, f.mime, f.filename);
  });
}
