import { officeRoute, privateFile } from "@/lib/server/office-route";
import { companyDocumentForStaff } from "@/lib/services/company-look";

// A company document for the office (Settings -> Proposal page -> Company documents).
export async function GET(_req: Request, { params }: RouteContext<"/company-documents/[id]">) {
  const { id } = await params;
  return officeRoute(async (user) => {
    const f = await companyDocumentForStaff(user, id);
    if (!f) return new Response("Not found", { status: 404 });
    return privateFile(f.body, f.contentType, f.name);
  });
}
