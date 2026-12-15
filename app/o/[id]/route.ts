// Drip email open tracking: a 1×1 GIF. Marks the OutboundMessage opened the first time it loads.
import { markOpened } from "@/lib/services/drips";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(_req: Request, ctx: RouteContext<"/o/[id]">) {
  const { id } = await ctx.params;
  await markOpened(id).catch(() => undefined);
  return new Response(GIF, { headers: { "content-type": "image/gif", "cache-control": "no-store, max-age=0" } });
}
