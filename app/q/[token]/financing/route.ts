import { openFinancing } from "@/lib/services/online-payments";
import { clientUrl } from "@/lib/env";

// "Check my rate" on a proposal link: tells the office, then opens the company's Acorn application.
export async function GET(_req: Request, { params }: RouteContext<"/q/[token]/financing">) {
  const { token } = await params;
  const url = await openFinancing(token);
  return Response.redirect(url ?? `${clientUrl()}/q/${token}`, 303);
}
