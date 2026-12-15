import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Doc, DocHead, Lines, Md, PartyBox } from "@/components/print/doc-parts";
import { formatYmd } from "@/lib/format";
import { PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { clientUrl } from "@/lib/env";
import { formatCents, formatRate, lineTotalCents } from "@/lib/money";
import { verifyDocPrint } from "@/lib/pdf";
import { formatPhone } from "@/lib/phone";
import { docStyleOf, socialsOf } from "@/lib/company-look";
import { docAccent, docCompany, docLinks, docLook } from "@/lib/server/doc-company";
import { SYSTEM } from "@/lib/services/actor";
import { remitTo } from "@/lib/services/company-info";
import { payChoices } from "@/lib/services/online-payments";
import { getInvoice, otherOpenInvoices } from "@/lib/services/invoices";

export const metadata: Metadata = { title: { absolute: "Invoice" }, robots: { index: false } };

const usd = (c: number) => formatCents(c, { cents: true });
const money = (c: number) => (c < 0 ? `(${usd(-c)})` : usd(c));
const day = (ymd: string) => formatYmd(ymd, new Date(0));

// Printed only by the PDF renderer, via a short-lived signed link (lib/pdf.ts docPrintUrl).
export default async function PrintInvoice({ params, searchParams }: PageProps<"/print/invoice/[id]">) {
  const { id } = await params;
  const check = verifyDocPrint("invoice", id, await searchParams);
  if (!check.ok) notFound();
  const inv = await getInvoice(SYSTEM("pdf"), id).catch(() => null);
  if (!inv || (inv.status === "draft" && !check.preview)) notFound();
  const company = docCompany(inv.company);
  const style = docStyleOf(inv.company.docStyle);
  const remit = remitTo(inv.company);
  const cols = style.invoice.columns;
  const priced = !inv.quantityOnly;
  // The tax per line is only known when the invoice has a rate. With it: Subtotal, Tax, Total; without: one Amount column.
  const taxBps = priced && cols.tax ? (inv.taxBps ?? 0) : 0;
  const owed = inv.status === "sent" && inv.balanceCents > 0;
  const payUrl = style.invoice.payLink && owed && (await payChoices(inv, "invoice")).methods.length > 0 ? `${clientUrl()}/i/${inv.token}` : null;
  const others = style.invoice.openInvoices ? await otherOpenInvoices(inv.id) : [];
  const links = style.invoice.links ? docLinks({ website: inv.company.website, socials: socialsOf(inv.company.socials) }) : [];
  const c = inv.job.customer;
  const p = inv.site;
  const site = p ? [p.street, [p.city, p.state].filter(Boolean).join(", ") + (p.zip ? ` ${p.zip}` : "")].filter((x) => x.trim()).join("\n") : "";
  const stamp =
    inv.state === "paid" ? ({ text: "Paid", tone: "paid" } as const) : inv.state === "void" ? ({ text: "Void", tone: "void" } as const) : inv.state === "draft" ? ({ text: "Draft", tone: "draft" } as const) : inv.state === "overdue" ? ({ text: "Past due", tone: "overdue" } as const) : undefined;

  return (
    <Doc accent={docAccent(style, company)} look={docLook(style)}>
      <DocHead
        company={company}
        title="Invoice"
        meta={[
          ["Invoice #", inv.number],
          ["Invoice date", day(inv.issuedOn)],
          ["Due date", day(inv.dueOn)],
          ...(inv.salesperson ? [["Salesperson", inv.salesperson.name] as [string, string]] : []),
          ...(inv.company.showTaxReg && inv.company.taxRegNumber ? [["Tax registration #", inv.company.taxRegNumber] as [string, string]] : []),
          ["Balance due", usd(inv.balanceCents), true],
        ]}
        stamp={stamp}
      />

      <div className="parties">
        <PartyBox label="Bill to">
          <div style={{ fontWeight: 600 }}>{c?.name}</div>
          <div className="muted small">
            {c?.billTo ? <Lines text={c.billTo} /> : <Lines text={site} />}
            {c?.email && <div>{c.email}</div>}
            {c?.phone && <div>{formatPhone(c.phone)}</div>}
          </div>
        </PartyBox>
        <PartyBox label="Project">
          <div style={{ fontWeight: 600 }}>{inv.title || inv.job.title}</div>
          <div className="muted small">
            {inv.job.number && <div>Job {inv.job.number}</div>}
            <Lines text={site} />
          </div>
        </PartyBox>
      </div>

      <table className="lines tnum">
        <thead>
          <tr>
            <th>Product / service</th>
            {(cols.qty || !priced) && <th className="num">Qty</th>}
            {cols.price && priced && <th className="num">Price</th>}
            {priced && cols.subtotal && <th className="num">{taxBps ? "Subtotal" : "Amount"}</th>}
            {taxBps > 0 && <th className="num">Tax</th>}
            {taxBps > 0 && <th className="num">Total</th>}
          </tr>
        </thead>
        <tbody>
          {inv.items.map((i) => {
            const total = lineTotalCents(i);
            const tax = i.taxable ? Math.round((total * taxBps) / 10_000) : 0;
            return (
              <tr key={i.id}>
                <td>
                  <div className="item">{i.description}</div>
                  {cols.note && <Md>{i.details}</Md>}
                </td>
                {(cols.qty || !priced) && <td className="num">{Number.isInteger(i.qty) ? i.qty : i.qty.toFixed(2)}</td>}
                {cols.price && priced && <td className={`num${i.unitCents < 0 ? " credit" : ""}`}>{money(i.unitCents)}</td>}
                {priced && cols.subtotal && <td className={`num${total < 0 ? " credit" : ""}`}>{money(total)}</td>}
                {taxBps > 0 && <td className="num">{money(tax)}</td>}
                {taxBps > 0 && <td className={`num${total < 0 ? " credit" : ""}`}>{money(total + tax)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="totals tnum">
        <table>
          <tbody>
            <tr>
              <td>Subtotal</td>
              <td>{usd(inv.subtotalCents)}</td>
            </tr>
            {inv.taxCents !== 0 && (
              <tr>
                <td>Sales tax{inv.taxBps != null ? ` (${formatRate(inv.taxBps)})` : ""}</td>
                <td>{usd(inv.taxCents)}</td>
              </tr>
            )}
            {inv.adjustments.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.name}
                  {a.percentBps != null ? ` (${formatRate(a.percentBps)})` : ""}
                </td>
                <td className={a.kind === "discount" ? "credit" : undefined}>{a.kind === "discount" ? `(${usd(a.amountCents)})` : usd(a.amountCents)}</td>
              </tr>
            ))}
            <tr className="total">
              <td>Total</td>
              <td>{usd(inv.totalCents)}</td>
            </tr>
            {inv.paidCents > 0 && (
              <tr>
                <td>Paid</td>
                <td>-{usd(inv.paidCents)}</td>
              </tr>
            )}
            {inv.status !== "void" && (
              <tr className="due">
                <td>Balance due</td>
                <td>{usd(inv.balanceCents)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {inv.payments.length > 0 && (
        <section className="section">
          <h2>Payments received</h2>
          <table className="grid-table tnum">
            <thead>
              <tr>
                <th>Date</th>
                <th>Method</th>
                <th>Reference</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {inv.payments.map((x) => (
                <tr key={x.id}>
                  <td>{day(x.paidOn)}</td>
                  <td>{PAY_METHOD_LABEL[x.method]}{x.isDeposit ? " (deposit)" : ""}</td>
                  <td>{x.reference || "—"}</td>
                  <td className="num">{usd(x.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {inv.notes && (
        <section className="section">
          <h2>Notes</h2>
          <Md className="">{inv.notes}</Md>
        </section>
      )}

      {payUrl && (
        <section className="section note">
          <h2>Pay online</h2>
          <a href={payUrl}>{payUrl}</a>
        </section>
      )}

      {others.length > 0 && (
        <section className="section">
          <h2>Other open invoices</h2>
          <table className="grid-table tnum">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Project</th>
                <th>Due</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {others.map((x) => (
                <tr key={x.id}>
                  <td>{x.number}</td>
                  <td>{x.title}</td>
                  <td>{day(x.dueOn)}</td>
                  <td className="num">{usd(x.balanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {inv.company.payInstructions && inv.balanceCents > 0 && (
        <section className="section note">
          <h2>How to pay</h2>
          <Md className="">{inv.company.payInstructions}</Md>
          {remit && (
            <div className="small" style={{ marginTop: 6 }}>
              <strong>Remit to:</strong> {remit.name}, {remit.address.split("\n").join(", ")}
            </div>
          )}
        </section>
      )}

      <div className="foot">
        Thank you for your business{company.phone ? `. Questions? Call ${company.phone}.` : "."}
        {links.length > 0 && (
          <div style={{ marginTop: 4 }}>
            {links.map((l, n) => (
              <span key={l.href}>
                {n > 0 && " · "}
                <a href={l.href}>{l.label}</a>
              </span>
            ))}
          </div>
        )}
      </div>
    </Doc>
  );
}
