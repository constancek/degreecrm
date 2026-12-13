import { ValidationError } from "@/lib/services/actor";
import { saveStep } from "@/lib/services/onboarding";
import { requestMeta } from "@/lib/server/request-meta";
import { jsonError } from "@/lib/server/json-error";

export async function POST(req: Request, ctx: RouteContext<"/api/onboard/[token]">) {
  const { token } = await ctx.params;
  try {
    const body = (await req.json().catch(() => null)) as { step?: unknown; data?: unknown } | null;
    if (typeof body?.step !== "string") throw new ValidationError("Bad request");
    return Response.json(await saveStep(token, body.step, body.data, await requestMeta()), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
