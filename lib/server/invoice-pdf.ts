import "server-only";
import { formatYmd } from "@/lib/format";
import { PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { formatCents, lineTotalCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import type { InvoiceView } from "@/lib/services/invoices";
import { makePdf } from "@/lib/simple-pdf";

const usd = (c: number) => formatCents(c, { cents: true });

export async function invoicePdf(inv: InvoiceView): Promise<Uint8Array> {
  const pdf = await makePdf();
  const c = inv.job.customer;
  const p = inv.job.property;
  pdf.heading(inv.company.legalName || inv.company.name, 18);
  if (inv.company.phone) pdf.text(formatPhone(inv.company.phone));
  pdf.heading(`Invoice ${inv.number}${inv.status === "void" ? " (VOID)" : inv.status === "draft" ? " (DRAFT)" : ""}`, 13);
  pdf.row("Date", formatYmd(inv.issuedOn, new Date(0)));
  pdf.row("Due", formatYmd(inv.dueOn, new Date(0)));
  pdf.row("Customer", c?.name ?? "");
  if (p) pdf.row("Address", `${p.street}, ${p.city}, ${p.state} ${p.zip ?? ""}`.trim());
  if (inv.title) pdf.row("For", inv.title);
  pdf.rule();
  for (const i of inv.items) pdf.amount(i.qty === 1 ? i.description : `${i.description} (${i.qty} at ${usd(i.unitCents)})`, usd(lineTotalCents(i)));
  pdf.rule();
  if (inv.taxCents) {
    pdf.amount("Subtotal", usd(inv.subtotalCents));
    pdf.amount("Sales tax", usd(inv.taxCents));
  }
  pdf.amount("Total", usd(inv.totalCents), { bold: true });
  for (const x of inv.payments) pdf.amount(`Received ${formatYmd(x.paidOn, new Date(0))} (${PAY_METHOD_LABEL[x.method]})`, `-${usd(x.amountCents)}`);
  if (inv.status !== "void") pdf.amount("Amount due", usd(inv.balanceCents), { bold: true });
  if (inv.notes) {
    pdf.rule();
    pdf.text(inv.notes);
  }
  if (inv.company.payInstructions && inv.balanceCents > 0) {
    pdf.rule();
    pdf.text("How to pay", { bold: true, gap: 2 });
    pdf.text(inv.company.payInstructions);
  }
  return pdf.bytes();
}
