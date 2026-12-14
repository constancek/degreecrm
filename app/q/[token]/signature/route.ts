import { privateFile } from "@/lib/server/office-route";
import { signatureImageByToken } from "@/lib/services/quotes";

export async function GET(_req: Request, { params }: RouteContext<"/q/[token]/signature">) {
  const img = await signatureImageByToken((await params).token);
  if (!img) return new Response("Not found", { status: 404 });
  return privateFile(img.body, "image/png", "signature.png");
}
