import { requireServiceOffice } from "@/lib/session";
import { csv } from "@/lib/csv";
import { easternYmd } from "@/lib/services/dispatch";
import { priceBookRows } from "@/lib/services/pricebook";

export async function GET() {
  await requireServiceOffice();
  const body = csv(await priceBookRows());
  return new Response(body, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="price-book-${easternYmd(new Date())}.csv"` },
  });
}
