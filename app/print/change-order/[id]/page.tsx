import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Doc, Lines, Md } from "@/components/print/doc-parts";
import { docStyleOf, socialsOf } from "@/lib/company-look";
import { formatYmd } from "@/lib/format";
import { formatCents, lineTotalCents } from "@/lib/money";
import { verifyDocPrint } from "@/lib/pdf";
import { formatPhone } from "@/lib/phone";
import { docAccent, docCompany, docLinks, docLook } from "@/lib/server/doc-company";
import { SYSTEM } from "@/lib/services/actor";
import { changeOrderSignatureImage, clientChangeOrder, getChangeOrder } from "@/lib/services/change-orders";

export const metadata: Metadata = { title: { absolute: "Change order" }, robots: { index: false } };

const usd = (c: number) => formatCents(c, { cents: true });
const longDay = (d: string) => new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });

// Printed only by the PDF renderer, via a short-lived signed link (lib/pdf.ts docPrintUrl).
export default async function PrintChangeOrder({ params, searchParams }: PageProps<"/print/change-order/[id]">) {
  const { id } = await params;
  const check = verifyDocPrint("change-order", id, await searchParams);
  if (!check.ok) notFound();
  const row = await getChangeOrder(SYSTEM("pdf"), id).catch(() => null);
  if (!row || ((row.status === "draft" || row.status === "cancelled") && !check.preview)) notFound();
  const c = await clientChangeOrder(row);
  const company = docCompany(row.company);
  const style = docStyleOf(row.company.docStyle);
  const cols = style.quote.columns;
  const links = style.quote.links ? docLinks({ website: row.company.website, socials: socialsOf(row.company.socials) }) : [];
  const sig = c.accepted?.hasImage ? await changeOrderSignatureImage(SYSTEM("pdf"), { id }).catch(() => null) : null;
  const status = c.accepted ? `Accepted via ${c.accepted.method === "staff" ? "the office" : "customer signature"} on ${longDay(c.accepted.at)}` : row.status === "cancelled" ? "CANCELLED" : "PENDING — not yet accepted";

  return (
    <Doc accent={docAccent(style, company)} look={docLook(style)}>
      <div className="doc-title">Change Order #{c.number}</div>
      <header className="head3">
        <div>
          <div style={{ fontWeight: 700 }}>{c.customer.name}</div>
          <div className="small">
            {c.customer.email && <div>{c.customer.email}</div>}
            {row.job.customer?.phone && <div>{formatPhone(row.job.customer.phone)}</div>}
            <div>{c.address}</div>
          </div>
          <div className="from">
            <div style={{ fontWeight: 700 }}>{company.legalName || company.name}</div>
            <div className="muted">
              <Lines text={company.address} />
              {company.phone && (
                <div>
                  <u>Phone:</u> {company.phone}
                </div>
              )}
              {company.license && <div>License {company.license}</div>}
            </div>
          </div>
        </div>
        <div className="logo">
          {/* eslint-disable-next-line @next/next/no-img-element -- printed by the PDF renderer */}
          {company.logo ? <img src={company.logo} alt="" /> : <div style={{ fontWeight: 700, fontSize: "14pt" }}>{company.name}</div>}
        </div>
        <table className="facts tnum small">
          <tbody>
            <tr>
              <td>Change Order #</td>
              <td>{c.number}</td>
            </tr>
            <tr>
              <td>Date</td>
              <td>{formatYmd(c.date, new Date(0))}</td>
            </tr>
            <tr>
              <td>Proposal #</td>
              <td>{c.proposal.number}</td>
            </tr>
            <tr>
              <td>Change Order Amount</td>
              <td>{usd(c.totals.totalCents)}</td>
            </tr>
          </tbody>
        </table>
      </header>

      <div className="bar">{c.title}</div>
      <div className="co-status">{status}</div>
      {c.note && <Md className="">{c.note}</Md>}

      <table className="lines compact tnum">
        <thead>
          <tr>
            <th>Product/Service</th>
            {cols.qty && <th className="num">Quantity</th>}
            {cols.price && <th className="num">Price</th>}
            {cols.subtotal && <th className="num">Subtotal</th>}
            {cols.tax && <th className="num">Tax</th>}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {c.items.map((i) => {
            const sub = lineTotalCents(i);
            const tax = i.taxable ? Math.round((sub * c.taxRateBps) / 10_000) : 0;
            return (
              <tr key={i.id}>
                <td>
                  <div className="item">{i.name}</div>
                  {cols.note && <Md>{i.description}</Md>}
                </td>
                {cols.qty && (
                  <td className="num">
                    {Number.isInteger(i.qty) ? i.qty : i.qty.toFixed(2)}
                    {i.unit && i.unit !== "each" ? ` ${i.unit}` : ""}
                  </td>
                )}
                {cols.price && <td className={`num${i.unitCents < 0 ? " credit" : ""}`}>{usd(i.unitCents)}</td>}
                {cols.subtotal && <td className="num">{usd(sub)}</td>}
                {cols.tax && <td className="num">{usd(tax)}</td>}
                <td className={`num${sub < 0 ? " credit" : ""}`}>{usd(sub + tax)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pkg-sum tnum">
        <div>Subtotal {usd(c.totals.subtotalCents)}</div>
        <div>Tax {usd(c.totals.taxCents)}</div>
        <div>
          <strong>Change Order Total {usd(c.totals.totalCents)}</strong>
        </div>
      </div>

      <div className="bar">Contract Summary</div>
      <table className="summary tnum">
        <tbody>
          <tr>
            <td>Contract before this change</td>
            <td>{usd(c.contractBeforeCents)}</td>
          </tr>
          <tr>
            <td>This change order</td>
            <td>{usd(c.totals.totalCents)}</td>
          </tr>
        </tbody>
      </table>
      <div className="grand tnum">
        <span>New Contract Total</span>
        <span className="pill">{usd(c.contractBeforeCents + c.totals.totalCents)}</span>
      </div>

      {style.quote.signatureLine && (
        <section className="section">
          <h2>Sign And Date To Accept Change Order</h2>
          <div className="sign">
            <div>
              <div className="sign-line">
                {/* eslint-disable-next-line @next/next/no-img-element -- printed by the PDF renderer */}
                {sig ? <img className="sig-img" src={`data:${sig.contentType};base64,${sig.body.toString("base64")}`} alt="Signature" /> : c.accepted?.method === "typed" ? <span className="sig">{c.accepted.signerName}</span> : null}
              </div>
              <div className="sign-label">Signature{c.accepted ? `: ${c.accepted.signerName}` : ""}</div>
            </div>
            <div>
              <div className="sign-line">{c.accepted ? longDay(c.accepted.at) : ""}</div>
              <div className="sign-label">Date</div>
            </div>
          </div>
        </section>
      )}

      <div className="foot">
        {company.legalName || company.name}
        {company.phone ? ` · ${company.phone}` : ""}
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
