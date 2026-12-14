import "server-only";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { QUOTE_STATUS_LABEL, formatPct, includedItems, itemCents, optionalItems, quoteTotals, type ClientQuote } from "@/lib/quote-math";
import { makePdf } from "@/lib/simple-pdf";

const usd = (c: number) => formatCents(c, { cents: true });
/** Markdown-ish text to plain lines for the PDF. */
const plain = (s: string) => s.replace(/\r/g, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#+\s*/gm, "");

/** The proposal as a PDF: what was approved once it is approved, else the first package with no add-ons. */
export async function quotePdf(q: ClientQuote, signaturePng?: Uint8Array | null): Promise<Uint8Array> {
  const pdf = await makePdf();
  const t = quoteTotals(q, q.accepted ? { packageId: q.accepted.packageId, optionIds: q.accepted.optionIds } : {});
  pdf.heading(q.company.name, 18);
  if (q.company.phone) pdf.text(formatPhone(q.company.phone));
  pdf.heading(`Proposal ${q.number}${q.status === "draft" ? " (DRAFT)" : ""}`, 14);
  pdf.row("Date", formatYmd(q.date, new Date(0)));
  pdf.row("Status", q.expired ? "Expired" : QUOTE_STATUS_LABEL[q.status]);
  if (q.expiresOn && q.status === "sent") pdf.row("Valid until", formatYmd(q.expiresOn, new Date(0)));
  pdf.row("Prepared for", [q.customer.name, q.customer.email, q.customer.phone && formatPhone(q.customer.phone)].filter(Boolean).join(", "));
  if (q.address) pdf.row("Project location", q.address);
  pdf.row("Project", q.title);
  if (q.clientNote) {
    pdf.rule();
    pdf.text(plain(q.clientNote));
  }
  const pkg = q.packages.find((p) => p.id === t.packageId);
  if (pkg) {
    pdf.rule();
    pdf.text(`Package: ${pkg.name}`, { bold: true });
    if (pkg.description) pdf.text(pkg.description);
  }
  pdf.rule();
  pdf.text("Line Items", { bold: true, size: 12 });
  for (const i of includedItems(q.items, t.packageId)) {
    pdf.amount(i.textOnly ? i.name : `${i.name}${i.qty !== 1 ? ` (${i.qty} ${i.unit})` : ""}`, i.textOnly || q.flags.quantityOnly ? "" : usd(itemCents(i)), { bold: true });
    if (i.description) pdf.text(plain(i.description), { size: 9, color: [0.3, 0.3, 0.3] });
  }
  if (pkg && pkg.priceCents !== null && !q.flags.quantityOnly) pdf.amount(`${pkg.name} package price`, usd(pkg.priceCents), { bold: true });
  const chosen = optionalItems(q.items, t.packageId).filter((i) => t.optionIds.includes(i.id));
  const offered = optionalItems(q.items, t.packageId).filter((i) => !t.optionIds.includes(i.id));
  for (const i of chosen) pdf.amount(`Add-on: ${i.name}`, usd(itemCents(i)), { bold: true });
  if (offered.length && !q.accepted) {
    pdf.text("Optional add-ons (not in the total)", { bold: true });
    for (const i of offered) pdf.amount(i.name, usd(itemCents(i)));
  }
  for (const s of q.sections) {
    pdf.rule();
    pdf.text(s.title, { bold: true, size: 12 });
    pdf.text(plain(s.body));
  }
  pdf.rule();
  pdf.text("Your Investment", { bold: true, size: 12 });
  pdf.amount("Line items", usd(t.subtotalCents));
  if (t.discountCents) pdf.amount(`${q.discountLabel || "Discount"}${q.discountBps ? ` (${formatPct(q.discountBps)})` : ""}`, `-${usd(t.discountCents)}`);
  if (t.taxCents) pdf.amount(`Tax (${formatPct(q.taxRateBps)})`, usd(t.taxCents));
  if (!q.flags.hideTotal) pdf.amount("Project total", usd(t.totalCents), { bold: true });
  if (t.depositCents) pdf.amount(`Deposit to start (${formatPct(q.depositBps)})`, usd(t.depositCents), { bold: true });
  if (q.flags.showSchedule) for (const s of t.schedule.slice(1)) pdf.amount(`${s.label}${q.flags.showSchedulePct ? ` (${formatPct(s.percentBps)})` : ""}`, usd(s.cents));
  else if (t.depositCents) pdf.amount("Balance at completion", usd(t.balanceCents));
  if (q.terms) {
    pdf.rule();
    pdf.text("Terms and Conditions", { bold: true, size: 12 });
    pdf.text(plain(q.terms), { size: 9 });
  }
  if (q.accepted) {
    pdf.rule();
    pdf.text("Approval", { bold: true, size: 12 });
    if (signaturePng) await pdf.png(signaturePng, 50);
    else if (q.accepted.method === "typed") pdf.signature(q.accepted.signerName);
    pdf.row("Approved by", q.accepted.signerName);
    pdf.row("Date", new Date(q.accepted.at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" }));
    pdf.row("How", q.accepted.method === "staff" ? "Recorded by the office (approved without an electronic signature)" : "Signed electronically on the proposal page");
  }
  return pdf.bytes();
}
