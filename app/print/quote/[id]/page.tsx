import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Doc, Lines, Md } from "@/components/print/doc-parts";
import { docStyleOf, socialsOf, type DocColumns } from "@/lib/company-look";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { verifyDocPrint } from "@/lib/pdf";
import { formatPhone } from "@/lib/phone";
import { formatPct, includedItems, itemCents, measurementsText, optionalItems, quoteTotals, type Measurements } from "@/lib/quote-math";
import { docAccent, docCompany, docLinks, docLook } from "@/lib/server/doc-company";
import { SYSTEM } from "@/lib/services/actor";
import { changeOrdersForPrint } from "@/lib/services/change-orders";
import { clientQuote, getQuote, quoteSignatureImage } from "@/lib/services/quotes";

export const metadata: Metadata = { title: { absolute: "Proposal" }, robots: { index: false } };

const usd = (c: number) => formatCents(c, { cents: true });
const day = (ymd: string) => formatYmd(ymd, new Date(0));
const longDay = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const imgSrc = (f: { body: Buffer; contentType: string }) => `data:${f.contentType};base64,${f.body.toString("base64")}`;

type Row = { id: string; name: string; description: string; qty: number; unit: string; unitCents: number; taxable: boolean; textOnly?: boolean; optional?: boolean; measurements?: Measurements };

/** One table of lines; which columns show comes from Settings -> PDF options (and "quantity only" hides money). */
function LineTable({ rows, cols, priced, rateBps, first = "Product/Service", optionIds, optional = false }: { rows: Row[]; cols: DocColumns; priced: boolean; rateBps: number; first?: string; optionIds?: string[]; optional?: boolean }) {
  const money = priced;
  const show = { qty: cols.qty, price: money && cols.price, subtotal: money && cols.subtotal, tax: money && cols.tax, total: money };
  const span = 1 + Object.values(show).filter(Boolean).length;
  return (
    <table className="lines compact tnum">
      <thead>
        <tr>
          <th>{first}</th>
          {show.qty && <th className="num">Quantity</th>}
          {show.price && <th className="num">Price</th>}
          {show.subtotal && <th className="num">Subtotal</th>}
          {show.tax && <th className="num">Tax</th>}
          {show.total && <th className="num">Total</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((i) => {
          if (i.textOnly)
            return (
              <tr key={i.id} className="text-row">
                <td colSpan={span}>
                  <div className="item">{i.name}</div>
                  {cols.note && <Md>{i.description}</Md>}
                </td>
              </tr>
            );
          const sub = itemCents({ qty: i.qty, unitCents: i.unitCents, textOnly: false });
          const tax = i.taxable ? Math.round((sub * rateBps) / 10_000) : 0;
          const isOpt = optional || Boolean(i.optional);
          const counted = !isOpt || optionIds?.includes(i.id);
          return (
            <tr key={i.id}>
              <td>
                <div className="item">{isOpt ? `Option - ${i.name}` : i.name}</div>
                {i.measurements && measurementsText(i.measurements) && <div className="small muted">{measurementsText(i.measurements)}</div>}
                {cols.note && <Md>{i.description}</Md>}
              </td>
              {show.qty && (
                <td className="num">
                  {qtyText(i.qty)}
                  {i.unit && i.unit !== "each" ? ` ${i.unit}` : ""}
                </td>
              )}
              {show.price && <td className="num">{usd(i.unitCents)}</td>}
              {show.subtotal && <td className="num">{usd(sub)}</td>}
              {show.tax && <td className="num">{usd(tax)}</td>}
              {show.total && <td className="num">{counted ? usd(sub + tax) : "---"}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SignBlock({ title, image, typed, name, date }: { title: string; image?: string | null; typed?: string | null; name?: string; date?: string }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      <div className="sign">
        <div>
          <div className="sign-line">
            {/* eslint-disable-next-line @next/next/no-img-element -- printed by the PDF renderer */}
            {image ? <img className="sig-img" src={image} alt="Signature" /> : typed ? <span className="sig">{typed}</span> : null}
          </div>
          <div className="sign-label">Signature{name ? `: ${name}` : ""}</div>
        </div>
        <div>
          <div className="sign-line">{date ?? ""}</div>
          <div className="sign-label">Date</div>
        </div>
      </div>
    </section>
  );
}

// Printed only by the PDF renderer, via a short-lived signed link (lib/pdf.ts docPrintUrl).
// Laid out like the remodeling-CRM proposal PDF Bulldog used before: packages, line items, change orders, summary, signatures.
export default async function PrintQuote({ params, searchParams }: PageProps<"/print/quote/[id]">) {
  const { id } = await params;
  const check = verifyDocPrint("quote", id, await searchParams);
  if (!check.ok) notFound();
  const row = await getQuote(SYSTEM("pdf"), id).catch(() => null);
  if (!row || (row.status === "draft" && !check.preview)) notFound();
  const q = clientQuote(row, { preview: check.preview });
  const company = docCompany(row.company);
  const style = docStyleOf(row.company.docStyle);
  const links = style.quote.links ? docLinks({ website: row.company.website, socials: socialsOf(row.company.socials) }) : [];
  const cols = style.quote.columns;
  const priced = !q.flags.quantityOnly;
  const p = row.site;
  const site = p ? [[p.street, p.unit].filter(Boolean).join(" "), [p.city, p.state].filter(Boolean).join(", ") + (p.zip ? ` ${p.zip}` : "")].filter((x) => x.trim()).join("\n") : q.address;
  const sig = q.accepted?.hasImage ? await quoteSignatureImage(SYSTEM("pdf"), id).catch(() => null) : null;
  const changeOrders = q.accepted ? await changeOrdersForPrint(id) : [];
  const acceptedCoCents = changeOrders.filter((c) => c.status === "accepted").reduce((s, c) => s + c.totals.totalCents, 0);

  const t = quoteTotals(q, q.accepted ? { packageId: q.accepted.packageId, optionIds: q.accepted.optionIds } : {});
  const rate = q.taxRateBps;
  // Lines in no package (the proposal's own line items), and each package's own lines.
  const looseLines = includedItems(q.items, null);
  const looseOptions = optionalItems(q.items, null);
  const pkgCards = q.packages.map((pk) => {
    const own = q.items.filter((i) => i.packageId === pk.id && !i.optional);
    const lineSum = own.reduce((s, i) => s + itemCents(i), 0);
    const sub = pk.priceCents ?? lineSum;
    const taxable = pk.priceCents !== null ? (pk.taxManual ? pk.priceCents : 0) : own.filter((i) => i.taxable).reduce((s, i) => s + itemCents(i), 0);
    const tax = Math.round((taxable * rate) / 10_000);
    const opts = optionalItems(q.items, pk.id).filter((i) => i.packageId === pk.id);
    return { pk, own, opts, sub, tax, total: sub + tax, selected: pk.id === t.packageId };
  });
  const pkg = pkgCards.find((c) => c.selected) ?? null;
  const looseSub = looseLines.reduce((s, i) => s + itemCents(i), 0) + looseOptions.filter((i) => t.optionIds.includes(i.id)).reduce((s, i) => s + itemCents(i), 0);
  const pkgOptSub = pkg ? pkg.opts.filter((i) => t.optionIds.includes(i.id)).reduce((s, i) => s + itemCents(i), 0) : 0;
  const grand = t.totalCents + acceptedCoCents;
  const facts: [string, string][] = [
    ["Proposal #", q.number],
    ["Proposal Date", day(q.date)],
  ];
  if (q.expiresOn && q.status === "sent") facts.push(["Valid Until", day(q.expiresOn)]);
  if (!q.flags.hideTotal && priced) facts.push(["Proposal Amount", usd(grand)]);
  if (t.depositCents && !q.flags.hideTopDeposit && priced) facts.push(["Deposit Required", usd(t.depositCents)]);
  const status = q.status === "draft" ? "Draft" : q.status === "rejected" ? "Rejected" : q.expired ? "Expired" : null;

  return (
    <Doc accent={docAccent(style, company)} look={docLook(style)}>
      <div className="doc-title">
        Proposal #{q.number}
        {status && <span className="stamp void" style={{ marginLeft: 12, fontSize: "10pt", verticalAlign: "middle" }}>{status}</span>}
      </div>

      <header className="head3">
        <div>
          <div style={{ fontWeight: 700 }}>{q.customer.name}</div>
          <div className="small">
            {q.customer.email && <div>{q.customer.email}</div>}
            {q.customer.phone && <div>{formatPhone(q.customer.phone)}</div>}
            <Lines text={site} />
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
            {facts.map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{v}</td>
              </tr>
            ))}
            {site && (
              <tr>
                <td>Job Address</td>
                <td>
                  <Lines text={site} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </header>

      {q.title && (
        <div className="section" style={{ marginTop: 16 }}>
          <h2>{q.title}</h2>
        </div>
      )}
      {q.clientNote && (
        <section className="section">
          <Md className="">{q.clientNote}</Md>
        </section>
      )}

      {pkgCards.length > 0 && (
        <>
          <div className="bar">Packages</div>
          {pkgCards
            .filter((c) => !q.accepted || c.selected)
            .map((c) => (
              <div key={c.pk.id} className={`pkg${c.selected || !q.accepted ? "" : " dim"}`}>
                <div className="pkg-name">
                  {c.pk.name}
                  {c.selected && q.accepted && <span className="chosen">(SELECTED)</span>}
                </div>
                <Md>{c.pk.description}</Md>
                {c.own.length > 0 && <LineTable rows={c.own} cols={c.pk.priceCents !== null ? { ...cols, price: false, subtotal: false, tax: false } : cols} priced={priced && c.pk.priceCents === null} rateBps={rate} first="Item" />}
                {c.opts.length > 0 && <LineTable rows={c.opts} cols={cols} priced={priced} rateBps={rate} first="Optional add-on" optional optionIds={t.optionIds} />}
                {priced && (
                  <div className="pkg-sum tnum">
                    <div>Subtotal {usd(c.sub)}</div>
                    <div>Tax {usd(c.tax)}</div>
                    <div>
                      <strong>Package Total {usd(c.total)}</strong>
                    </div>
                  </div>
                )}
              </div>
            ))}
        </>
      )}

      {(looseLines.length > 0 || looseOptions.length > 0) && (
        <>
          <div className="bar">Line Items</div>
          <LineTable rows={[...looseLines, ...looseOptions.filter((i) => !q.accepted || t.optionIds.includes(i.id))]} cols={cols} priced={priced} rateBps={rate} optionIds={t.optionIds} />
          {looseOptions.length > 0 && !q.accepted && (
            <div className="muted small" style={{ marginTop: 4 }}>
              Options show &quot;---&quot; until you choose them.
            </div>
          )}
        </>
      )}

      {changeOrders.map((c) => (
        <section key={c.id}>
          <div className="co-head">
            <div className="doc-title">Change Order #{c.number}</div>
            {c.title && <div className="small muted">{c.title}</div>}
            <span className={`tag ${c.status === "accepted" ? "accepted" : "pending"}`}>{c.status === "accepted" && c.acceptedAt ? `Accepted via ${c.signatureMethod === "staff" ? "the office" : "customer signature"} on ${longDay(c.acceptedAt)}` : "PENDING — not yet accepted"}</span>
          </div>
          <LineTable rows={c.items.map((i) => ({ ...i, textOnly: false }))} cols={cols} priced={priced} rateBps={c.taxRateBps} />
          {priced && (
            <table className="tot tnum">
              <tbody>
                <tr>
                  <td>Subtotal</td>
                  <td>{usd(c.totals.subtotalCents)}</td>
                </tr>
                <tr>
                  <td>Tax</td>
                  <td>{usd(c.totals.taxCents)}</td>
                </tr>
                <tr className="t">
                  <td>Total</td>
                  <td>{usd(c.totals.totalCents)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {style.quote.signatureLine && (
            <SignBlock title="Sign And Date To Accept Change Order" image={c.signature ? imgSrc(c.signature) : null} typed={c.signatureMethod === "typed" ? c.signerName : null} name={c.signerName || undefined} date={c.acceptedAt ? longDay(c.acceptedAt) : undefined} />
          )}
        </section>
      ))}

      {priced && (
        <>
          <div className="bar">Proposal Summary</div>
          <table className="summary tnum">
            <tbody>
              {pkg && (
                <tr>
                  <td>{pkg.pk.name}</td>
                  <td>{usd(pkg.sub + pkgOptSub)}</td>
                </tr>
              )}
              {(looseLines.length > 0 || looseOptions.length > 0) && (
                <tr>
                  <td>Line Item Total</td>
                  <td>{usd(looseSub)}</td>
                </tr>
              )}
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
                  <td>Tax ({formatPct(rate)})</td>
                  <td>{usd(t.taxCents)}</td>
                </tr>
              )}
              {changeOrders.length > 0 && (
                <tr>
                  <td>Accepted Change Orders Total</td>
                  <td>{usd(acceptedCoCents)}</td>
                </tr>
              )}
            </tbody>
          </table>
          {!q.flags.hideTotal && (
            <div className="grand tnum">
              <span>Proposal Total</span>
              <span className="pill">{usd(grand)}</span>
            </div>
          )}
          {t.depositCents > 0 && !q.flags.hideBottomDeposit && (
            <div className="pkg-sum tnum">
              <strong>
                Deposit Required {usd(t.depositCents)}
                {q.depositCents === null ? ` (${formatPct(q.depositBps)})` : ""}
              </strong>
            </div>
          )}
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
        </>
      )}

      {q.sections.map((s) => (
        <section key={s.id} className="section">
          <h2>{s.title}</h2>
          <Md className="">{s.body}</Md>
        </section>
      ))}

      {q.videoUrl && (
        <section className="section video">
          <h2>Video</h2>
          <a href={q.videoUrl}>{q.videoUrl}</a>
        </section>
      )}

      {q.terms && (
        <section className="section small">
          <h2>Terms and Conditions</h2>
          <Md className="">{q.terms}</Md>
        </section>
      )}

      {style.quote.signatureLine && (
        <SignBlock
          title="Sign And Date To Accept Proposal"
          image={sig ? imgSrc(sig) : null}
          typed={q.accepted?.method === "typed" ? q.accepted.signerName : null}
          name={q.accepted?.signerName}
          date={q.accepted ? longDay(q.accepted.at) : undefined}
        />
      )}
      {q.accepted?.method === "staff" && <div className="muted small">Approval recorded by the office (approved without an electronic signature).</div>}

      {q.countersign && (
        <SignBlock title={`Countersigned by ${company.legalName || company.name}`} typed={q.countersign.at ? q.countersign.name : null} name={q.countersign.name} date={q.countersign.at ? longDay(q.countersign.at) : undefined} />
      )}

      <div className="foot">
        Thank you for considering {company.legalName || company.name}
        {company.phone ? `. Questions? Call ${company.phone}.` : "."}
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
