import { officeRoute, privateFile } from "@/lib/server/office-route";
import { quoteSignatureImage } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/quotes/[id]/signature">) {
  return officeRoute(async (user) => {
    const img = await quoteSignatureImage(user, (await params).id);
    if (!img) return new Response("Not found", { status: 404 });
    return privateFile(img.body, "image/png", "signature.png");
  });
}
