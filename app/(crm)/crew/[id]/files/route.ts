import { DOC_KINDS } from "@/lib/crew-labels";
import { officeRoute } from "@/lib/server/office-route";
import { ValidationError } from "@/lib/services/actor";
import { addWorkerFile } from "@/lib/services/crew";

export async function POST(req: Request, ctx: RouteContext<"/crew/[id]/files">) {
  const { id } = await ctx.params;
  return officeRoute(async (user) => {
    const form = await req.formData();
    const kind = DOC_KINDS.find((k) => k === form.get("kind"));
    if (!kind) throw new ValidationError("Pick what the file is");
    await addWorkerFile(user, id, kind, form);
    return Response.json({ ok: true });
  });
}
