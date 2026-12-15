import { documentPdf } from "@/lib/pdf";
import { officeRoute, privateFile } from "@/lib/server/office-route";
import { getStatement } from "@/lib/services/statements";

/** Download Statement PDF (office). */
export async function GET(_req: Request, { params }: RouteContext<"/statements/[id]/pdf">) {
  return officeRoute(async (user) => {
    const st = await getStatement(user, (await params).id);
    return privateFile(await documentPdf("statement", st.id), "application/pdf", `Statement ${st.customer.name} ${st.asOf}.pdf`, true);
  });
}
