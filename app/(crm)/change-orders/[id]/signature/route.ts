import { officeRoute, privateFile } from "@/lib/server/office-route";
import { changeOrderSignatureImage } from "@/lib/services/change-orders";

export async function GET(_req: Request, { params }: RouteContext<"/change-orders/[id]/signature">) {
  return officeRoute(async (user) => {
    const img = await changeOrderSignatureImage(user, { id: (await params).id });
    if (!img) return new Response("Not found", { status: 404 });
    return privateFile(img.body, "image/png", "signature.png");
  });
}
