import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Doc, DocHead, Lines, PartyBox } from "@/components/print/doc-parts";
import { formatYmd } from "@/lib/format";
import { PAY_METHOD_LABEL, INVOICE_STATE_LABEL } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { verifyDocPrint } from "@/lib/pdf";
import { formatPhone } from "@/lib/phone";
import { docStyleOf } from "@/lib/company-look";
import { docAccent, docCompany, docLook } from "@/lib/server/doc-company";
import { SYSTEM } from "@/lib/services/actor";
import { getStatement } from "@/lib/services/statements";

export const metadata: Metadata = { title: { absolute: "Statement" }, robots: { index: false } };

const usd = (c: number) => formatCents(c, { cents: true });
const day = (ymd: string) => formatYmd(ymd, new Date(0));

// Printed only by the PDF renderer, via a short-lived signed link (lib/pdf.ts docPrintUrl).
export default async function PrintStatement({ params, searchParams }: PageProps<"/print/statement/[id]">) {
  const { id } = await params;
  if (!verifyDocPrint("statement", id, await searchParams).ok) notFound();
  const st = await getStatement(SYSTEM("pdf"), id).catch(() => null);
  if (!st) notFound();
  const company = docCompany(st.company);
  const c = st.customer;
  const p = c.property;
  const site = p ? [p.street, [p.city, p.state].filter(Boolean).join(", ") + (p.zip ? ` ${p.zip}` : "")].filter((x) => x.trim()).join("\n") : "";

  return (
    <Doc accent={docAccent(docStyleOf(st.company.docStyle), company)} look={docLook(docStyleOf(st.company.docStyle))}>
      <DocHead
        company={company}
        title="Statement"
        meta={[
          ["Statement date", day(st.asOf)],
          ...(st.kind === "range" ? [["Period", `${day(st.fromOn!)} to ${day(st.toOn!)}`] as [string, string]] : [["Shows", "Open invoices"] as [string, string]]),
          ["Balance due", usd(st.totals.balanceCents), true],
        ]}
      />
      <div className="parties">
        <PartyBox label="Customer">
          <div style={{ fontWeight: 600 }}>{c.name}</div>
          <div className="muted small">
            {c.billTo ? <Lines text={c.billTo} /> : <Lines text={site} />}
            {c.email && <div>{c.email}</div>}
            {c.phone && <div>{formatPhone(c.phone)}</div>}
          </div>
        </PartyBox>
      </div>

      <section className="section">
        <h2>Invoices</h2>
        {st.rows.length === 0 ? (
          <p className="muted">{st.kind === "range" ? "No invoices in this period." : "No open invoices."}</p>
        ) : (
          <table className="grid-table tnum">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Date</th>
                <th>Due</th>
                <th>Status</th>
                <th className="num">Amount</th>
                <th className="num">Paid</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {st.rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.number}
                    <div className="muted small">{r.title}</div>
                  </td>
                  <td>{day(r.issuedOn)}</td>
                  <td>{day(r.dueOn)}</td>
                  <td>{r.state === "overdue" ? "Past due" : INVOICE_STATE_LABEL[r.state]}</td>
                  <td className="num">{usd(r.totalCents)}</td>
                  <td className="num">{usd(r.paidCents)}</td>
                  <td className="num">{usd(r.balanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="totals tnum">
        <table>
          <tbody>
            <tr>
              <td>Invoiced</td>
              <td>{usd(st.totals.billedCents)}</td>
            </tr>
            <tr>
              <td>Paid</td>
              <td>-{usd(st.totals.paidCents)}</td>
            </tr>
            {st.totals.overdueCents > 0 && (
              <tr>
                <td>Past due</td>
                <td>{usd(st.totals.overdueCents)}</td>
              </tr>
            )}
            <tr className="due">
              <td>Balance due</td>
              <td>{usd(st.totals.balanceCents)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {st.payments.length > 0 && (
        <section className="section">
          <h2>{st.kind === "range" ? "Payments in this period" : "Payments received"}</h2>
          <table className="grid-table tnum">
            <thead>
              <tr>
                <th>Date</th>
                <th>Invoice</th>
                <th>Method</th>
                <th>Reference</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {st.payments.map((x) => (
                <tr key={x.id}>
                  <td>{day(x.paidOn)}</td>
                  <td>{x.invoiceNumber}</td>
                  <td>
                    {PAY_METHOD_LABEL[x.method]}
                    {x.isDeposit ? " (deposit)" : ""}
                  </td>
                  <td>{x.reference || "—"}</td>
                  <td className="num">{usd(x.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="foot">Thank you for your business{company.phone ? `. Questions? Call ${company.phone}.` : "."}</div>
    </Doc>
  );
}
