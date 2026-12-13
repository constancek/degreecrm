import { removeFromWorker, uploadFromWorker } from "@/lib/services/onboarding";
import { jsonError } from "@/lib/server/json-error";

export async function POST(req: Request, ctx: RouteContext<"/api/onboard/[token]/upload">) {
  const { token } = await ctx.params;
  try {
    return Response.json(await uploadFromWorker(token, await req.formData()), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/onboard/[token]/upload">) {
  const { token } = await ctx.params;
  try {
    return Response.json(await removeFromWorker(token, new URL(req.url).searchParams.get("id") ?? ""), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
