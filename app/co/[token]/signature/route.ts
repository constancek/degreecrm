import { privateFile } from "@/lib/server/office-route";
import { changeOrderSignatureImage } from "@/lib/services/change-orders";

export async function GET(_req: Request, { params }: RouteContext<"/co/[token]/signature">) {
  const img = await changeOrderSignatureImage(null, { token: (await params).token });
  if (!img) return new Response("Not found", { status: 404 });
  return privateFile(img.body, "image/png", "signature.png");
}
