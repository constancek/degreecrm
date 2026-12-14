import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Doc, DocHead, Lines, Md, PartyBox } from "@/components/print/doc-parts";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { verifyDocPrint } from "@/lib/pdf";
import { formatPhone } from "@/lib/phone";
import { formatPct, includedItems, itemCents, optionalItems, quoteTotals } from "@/lib/quote-math";
import { docCompany } from "@/lib/server/doc-company";
import { SYSTEM } from "@/lib/services/actor";
import { clientQuote, getQuote, quoteSignatureImage } from "@/lib/services/quotes";

export const metadata: Metadata = { title: { absolute: "Proposal" }, robots: { index: false } };

const usd = (c: number) => formatCents(c, { cents: true });
const day = (ymd: string) => formatYmd(ymd, new Date(0));
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

// Printed only by the PDF renderer, via a short-lived signed link (lib/pdf.ts docPrintUrl).
// What was approved once it is approved, else the first package with no add-ons (same as the customer's page).
export default async function PrintQuote({ params, searchParams }: PageProps<"/print/quote/[id]">) {
  const { id } = await params;
  const check = verifyDocPrint("quote", id, await searchParams);
  if (!check.ok) notFound();
  const row = await getQuote(SYSTEM("pdf"), id).catch(() => null);
  if (!row || (row.status === "draft" && !check.preview)) notFound();
  const q = clientQuote(row, { preview: check.preview });
  const company = docCompany(row.company);
  const p = row.job.property;
  const site = p ? [[p.street, p.unit].filter(Boolean).join(" "), [p.city, p.state].filter(Boolean).join(", ") + (p.zip ? ` ${p.zip}` : "")].filter((x) => x.trim()).join("\n") : "";
  const sig = q.accepted?.hasImage ? await quoteSignatureImage(SYSTEM("pdf"), id).catch(() => null) : null;
  const t = quoteTotals(q, q.accepted ? { packageId: q.accepted.packageId, optionIds: q.accepted.optionIds } : {});
  const pkg = q.packages.find((p) => p.id === t.packageId) ?? null;
  const lines = includedItems(q.items, t.packageId);
  const options = optionalItems(q.items, t.packageId);
  const chosen = options.filter((i) => t.optionIds.includes(i.id));
  const offered = q.accepted ? [] : options.filter((i) => !t.optionIds.includes(i.id));
  const priced = !q.flags.quantityOnly;
  // A package with a typed price replaces its own lines' prices.
  const lumpPkg = pkg && pkg.priceCents !== null;
  const lineCents = (i: (typeof lines)[number]) => (i.textOnly || !priced || (lumpPkg && i.packageId === pkg!.id) ? null : itemCents(i));
  const stamp =
    q.status === "accepted"
      ? ({ text: "Approved", tone: "paid" } as const)
      : q.status === "draft"
        ? ({ text: "Draft", tone: "draft" } as const)
        : q.status === "rejected"
          ? ({ text: "Declined", tone: "overdue" } as const)
          : q.expired
            ? ({ text: "Expired", tone: "void" } as const)
            : undefined;
  const meta: [string, string, boolean?][] = [
    ["Proposal #", q.number],
    ["Date", day(q.date)],
  ];
  if (q.expiresOn && q.status === "sent") meta.push(["Valid until", day(q.expiresOn)]);
  if (!q.flags.hideTotal) meta.push(["Project total", usd(t.totalCents), true]);
  if (t.depositCents && !q.flags.hideTopDeposit) meta.push(["Deposit to start", usd(t.depositCents)]);

  return (
    <Doc accent={company.color}>
      <DocHead company={company} title="Proposal" meta={meta} stamp={stamp} />

      <div className="parties">
        <PartyBox label="Prepared for">
          <div style={{ fontWeight: 600 }}>{q.customer.name}</div>
          <div className="muted small">
            {q.customer.email && <div>{q.customer.email}</div>}
            {q.customer.phone && <div>{formatPhone(q.customer.phone)}</div>}
          </div>
        </PartyBox>
        <PartyBox label="Project">
          <div style={{ fontWeight: 600 }}>{q.title}</div>
          <div className="muted small">
            <Lines text={site} />
          </div>
        </PartyBox>
      </div>

      {q.clientNote && (
        <section className="section">
          <Md className="">{q.clientNote}</Md>
        </section>
      )}

      {pkg && (
        <section className="section note">
          <h2>{pkg.name}</h2>
          <Md>{pkg.description}</Md>
        </section>
      )}

      <table className="lines tnum">
        <thead>
          <tr>
            <th>Scope of work</th>
            <th className="num">Qty</th>
            {priced && <th className="num">Amount</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((i) =>
            i.textOnly ? (
              <tr key={i.id} className="text-row">
                <td colSpan={priced ? 3 : 2}>
                  <div className="item">{i.name}</div>
                  <Md>{i.description}</Md>
                </td>
              </tr>
            ) : (
              <tr key={i.id}>
                <td>
                  <div className="item">{i.name}</div>
                  <Md>{i.description}</Md>
                </td>
                <td className="num">
                  {qtyText(i.qty)}
                  {i.unit && i.unit !== "each" ? ` ${i.unit}` : ""}
                </td>
                {priced && <td className="num">{lineCents(i) === null ? "Included" : usd(lineCents(i)!)}</td>}
              </tr>
            ),
          )}
          {lumpPkg && priced && (
            <tr>
              <td>
                <div className="item">{pkg!.name}: package price</div>
              </td>
              <td className="num" />
              <td className="num">{usd(pkg!.priceCents!)}</td>
            </tr>
          )}
          {chosen.map((i) => (
            <tr key={i.id}>
              <td>
                <div className="item">Add-on: {i.name}</div>
                <Md>{i.description}</Md>
              </td>
              <td className="num">{qtyText(i.qty)}</td>
              {priced && <td className="num">{usd(itemCents(i))}</td>}
            </tr>
          ))}
        </tbody>
      </table>

      {offered.length > 0 && (
        <section className="section">
          <h2>Optional add-ons</h2>
          <div className="muted small" style={{ marginBottom: 6 }}>
            Not in the total. Ask us to add any of these.
          </div>
          <table className="grid-table tnum">
            <tbody>
              {offered.map((i) => (
                <tr key={i.id}>
                  <td>
                    <strong>{i.name}</strong>
                    <Md>{i.description}</Md>
                  </td>
                  <td className="num">{usd(itemCents(i))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="section">
        <h2>Your investment</h2>
        <div className="totals tnum" style={{ marginTop: 0 }}>
          <table>
            <tbody>
              <tr>
                <td>Subtotal</td>
                <td>{usd(t.subtotalCents)}</td>
              </tr>
              {t.discountCents > 0 && (
                <tr>
                  <td>
                    {q.discountLabel || "Discount"}
                    {q.discountBps ? ` (${formatPct(q.discountBps)})` : ""}
                  </td>
                  <td>-{usd(t.discountCents)}</td>
                </tr>
              )}
              {t.taxCents !== 0 && (
                <tr>
                  <td>Sales tax ({formatPct(q.taxRateBps)})</td>
                  <td>{usd(t.taxCents)}</td>
                </tr>
              )}
              {!q.flags.hideTotal && (
                <tr className="total">
                  <td>Project total</td>
                  <td>{usd(t.totalCents)}</td>
                </tr>
              )}
              {t.depositCents > 0 && !q.flags.hideBottomDeposit && (
                <tr className="due">
                  <td>Deposit to start ({formatPct(q.depositBps)})</td>
                  <td>{usd(t.depositCents)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {q.flags.showSchedule && t.schedule.length > 1 && (
          <table className="grid-table tnum" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>Payment schedule</th>
                {q.flags.showSchedulePct && <th className="num">Share</th>}
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {t.schedule
                .filter((s) => s.cents > 0)
                .map((s, n) => (
                  <tr key={n}>
                    <td>{s.label}</td>
                    {q.flags.showSchedulePct && <td className="num">{formatPct(s.percentBps)}</td>}
                    <td className="num">{usd(s.cents)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>

      {q.sections.map((s) => (
        <section key={s.id} className="section">
          <h2>{s.title}</h2>
          <Md className="">{s.body}</Md>
        </section>
      ))}

      {q.terms && (
        <section className="section small">
          <h2>Terms and conditions</h2>
          <Md className="">{q.terms}</Md>
        </section>
      )}

      {q.accepted && (
        <section className="section box">
          <div className="label">Approval</div>
          {sig ? (
            // eslint-disable-next-line @next/next/no-img-element -- printed by the PDF renderer
            <img className="sig-img" src={`data:${sig.contentType};base64,${sig.body.toString("base64")}`} alt="Signature" />
          ) : q.accepted.method === "typed" ? (
            <div className="sig">{q.accepted.signerName}</div>
          ) : null}
          <table className="grid-table" style={{ marginTop: 6 }}>
            <tbody>
              <tr>
                <td className="muted">Approved by</td>
                <td>{q.accepted.signerName}</td>
              </tr>
              <tr>
                <td className="muted">Date</td>
                <td>{new Date(q.accepted.at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" })}</td>
              </tr>
              <tr>
                <td className="muted">How</td>
                <td>{q.accepted.method === "staff" ? "Recorded by the office (approved without an electronic signature)" : "Signed electronically on the proposal page"}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      <div className="foot">Thank you for considering {company.legalName || company.name}{company.phone ? `. Questions? Call ${company.phone}.` : "."}</div>
    </Doc>
  );
}
