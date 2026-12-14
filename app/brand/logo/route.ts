import { getBlobStore } from "@/lib/integrations/blob";
import { getCompany } from "@/lib/services/company";
import { companyLogoFile } from "@/lib/services/companies";

// The company logo, served on both hosts (client pages and PDFs use it). Versioned URLs (?v=) cache forever.
// ?company=<id>: that company's invoice/proposal logo (Settings -> Invoices and proposals).
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("company");
  if (id) {
    const f = await companyLogoFile(id);
    if (!f) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(f.body), { headers: { "content-type": f.contentType, "cache-control": "public, max-age=31536000, immutable" } });
  }
  const company = await getCompany();
  const file = company.logoPath ? await getBlobStore().get(company.logoPath) : null;
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.body), {
    headers: { "content-type": file.contentType, "cache-control": "public, max-age=31536000, immutable" },
  });
}
