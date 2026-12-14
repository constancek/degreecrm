import { documentPdf } from "@/lib/pdf";
import { privateFile } from "@/lib/server/office-route";
import { changeOrderByToken } from "@/lib/services/change-orders";

export async function GET(_req: Request, { params }: RouteContext<"/co/[token]/pdf">) {
  const c = await changeOrderByToken((await params).token);
  if (!c || c.status === "cancelled") return new Response("Not found", { status: 404 });
  return privateFile(await documentPdf("change-order", c.id), "application/pdf", `change-order-${c.number}.pdf`);
}
