import { documentPdf } from "@/lib/pdf";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { getChangeOrder } from "@/lib/services/change-orders";

export async function GET(_req: Request, { params }: RouteContext<"/change-orders/[id]/pdf">) {
  return officeRoute(async (user) => {
    const c = await getChangeOrder(user, (await params).id);
    return privateFile(await documentPdf("change-order", c.id, { preview: true }), "application/pdf", `change-order-${c.number}.pdf`);
  });
}
