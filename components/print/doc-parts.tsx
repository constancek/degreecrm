// Paper parts for Bulldog's printed invoices and proposals (the PDF renderer prints /print/invoice and /print/quote).
// Own stylesheet (DOC_CSS), so the app theme's colour remaps never reach the paper. Accent = the company's colour.

import ReactMarkdown from "react-markdown";

export const DOC_CSS = `
.doc { --accent: #c62a2a; --logo: 88px; --foot: 9pt; color: #1f2328; font-family: var(--doc-font, var(--font-onest)), Helvetica, Arial, sans-serif; font-size: 10.5pt; line-height: 1.45; background: #fff; }
.doc h1, .doc h2, .doc h3 { font-family: var(--doc-font, var(--font-montserrat)), Helvetica, Arial, sans-serif; margin: 0; color: #111418; }
.doc .muted { color: #5b636e; }
.doc .small { font-size: 9pt; }
.doc .head { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; padding-bottom: 14px; border-bottom: 3px solid var(--accent); }
.doc .brand { display: flex; gap: 14px; align-items: flex-start; }
.doc .brand img { max-height: var(--logo); max-width: calc(var(--logo) * 1.8); object-fit: contain; }
.doc .brand .name { font-weight: 700; font-size: 13pt; color: #111418; }
.doc .title { text-align: right; }
.doc .title h1 { font-size: 22pt; letter-spacing: -0.01em; color: var(--accent); }
.doc .meta { margin-top: 8px; border-collapse: collapse; margin-left: auto; }
.doc .meta td { padding: 2px 0 2px 16px; text-align: right; white-space: nowrap; }
.doc .meta td:first-child { color: #5b636e; }
.doc .meta .strong td { font-weight: 700; font-size: 11.5pt; color: #111418; }
.doc .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 18px; }
.doc .box { border: 1px solid #dfe3e8; padding: 10px 12px; break-inside: avoid; }
.doc .box .label { font-size: 8.5pt; font-weight: 700; color: var(--accent); margin-bottom: 4px; }
.doc .lines { width: 100%; border-collapse: collapse; margin-top: 20px; }
.doc .lines thead th { background: #111418; color: #fff; font-weight: 600; font-size: 9pt; text-align: left; padding: 7px 10px; }
.doc .lines thead th.num, .doc .lines td.num { text-align: right; white-space: nowrap; }
.doc .lines tbody td { padding: 9px 10px; border-bottom: 1px solid #e6e9ed; vertical-align: top; }
.doc .lines tbody tr { break-inside: avoid; }
.doc .lines .item { font-weight: 600; color: #111418; }
.doc .lines .credit { color: #0f7a3d; }
.doc .lines .text-row td { background: #f6f7f9; font-weight: 600; }
.doc .md { margin-top: 4px; font-size: 9pt; color: #4a525c; }
.doc .md p { margin: 0 0 4px; }
.doc .md ul, .doc .md ol { margin: 2px 0 6px; padding-left: 18px; }
.doc .md ul { list-style: disc; } .doc .md ol { list-style: decimal; }
.doc .md li { margin: 1px 0; }
.doc .md strong { color: #1f2328; }
.doc .md h1, .doc .md h2, .doc .md h3 { font-size: 9.5pt; margin: 6px 0 2px; }
.doc .totals { display: flex; justify-content: flex-end; margin-top: 12px; break-inside: avoid; }
.doc .totals table { min-width: 270px; border-collapse: collapse; }
.doc .totals td { padding: 4px 10px; }
.doc .totals td:last-child { text-align: right; white-space: nowrap; }
.doc .totals .total td { border-top: 2px solid #111418; font-weight: 700; font-size: 11.5pt; padding-top: 7px; }
.doc .totals .due td { background: var(--accent); color: #fff; font-weight: 700; font-size: 12pt; padding: 8px 10px; }
.doc .section { margin-top: 22px; break-inside: avoid; }
.doc .section h2 { font-size: 12pt; margin-bottom: 6px; }
.doc .grid-table { width: 100%; border-collapse: collapse; }
.doc .grid-table th { text-align: left; font-size: 8.5pt; color: #5b636e; font-weight: 600; border-bottom: 1px solid #dfe3e8; padding: 5px 8px; }
.doc .grid-table td { padding: 6px 8px; border-bottom: 1px solid #eef0f3; }
.doc .grid-table .num { text-align: right; white-space: nowrap; }
.doc .note { background: #f6f7f9; border-left: 3px solid var(--accent); padding: 10px 12px; }
.doc .stamp { display: inline-block; border: 2px solid currentColor; padding: 2px 10px; font-weight: 700; font-size: 11pt; margin-top: 6px; }
.doc .stamp.paid { color: #0f7a3d; } .doc .stamp.void, .doc .stamp.draft { color: #8a929c; } .doc .stamp.overdue { color: #b42318; }
.doc .foot { margin-top: 28px; padding-top: 10px; border-top: 1px solid #dfe3e8; text-align: center; color: #5b636e; font-size: var(--foot); }
.doc .foot a { color: inherit; }
.doc .doc-title { text-align: center; font-size: 22pt; font-weight: 400; color: #c4c8cd; margin-bottom: 10px; }
.doc .head3 { display: grid; grid-template-columns: 1fr auto 1fr; gap: 20px; align-items: start; }
.doc .head3 .logo { text-align: center; }
.doc .head3 .logo img { max-height: var(--logo); max-width: calc(var(--logo) * 2); object-fit: contain; }
.doc .head3 .facts { justify-self: end; }
.doc .head3 .facts td { padding: 1px 0 1px 14px; vertical-align: top; }
.doc .head3 .facts td:first-child { color: #5b636e; padding-left: 0; white-space: nowrap; }
.doc .head3 .facts td:last-child { text-align: right; }
.doc .from { margin-top: 10px; font-size: 9pt; }
.doc .bar { background: var(--accent); color: #fff; font-weight: 600; font-size: 11pt; padding: 6px 10px; margin: 22px 0 10px; break-after: avoid; }
.doc .pkg { border: 1.5px solid var(--accent); border-radius: 6px; padding: 12px 14px; margin-bottom: 12px; break-inside: avoid; }
.doc .pkg.dim { border-color: #dfe3e8; }
.doc .pkg-name { font-weight: 700; font-size: 12pt; }
.doc .chosen { color: #12a889; font-size: 8.5pt; font-weight: 700; margin-left: 8px; }
.doc .pkg-sum { text-align: right; margin-top: 8px; font-size: 9.5pt; }
.doc .pkg-sum strong { font-size: 10.5pt; }
.doc .lines.compact { margin-top: 8px; }
.doc .lines.compact thead th { background: none; color: #111418; font-weight: 700; border-bottom: 1px solid #9aa1a9; padding: 6px 8px; }
.doc .co-status { font-size: 9pt; color: #5b636e; margin: -4px 0 6px; }
.doc .co-head { text-align: center; margin-top: 26px; break-after: avoid; }
.doc .co-head .doc-title { font-size: 17pt; margin-bottom: 4px; }
.doc .tag { display: inline-block; font-size: 8pt; font-weight: 700; padding: 2px 8px; border-radius: 3px; }
.doc .tag.pending { background: #fdf0c2; color: #8a6100; } .doc .tag.accepted { background: #d9f2e4; color: #0f7a3d; }
.doc .tot { margin-left: auto; margin-top: 8px; border-collapse: collapse; min-width: 280px; break-inside: avoid; }
.doc .tot td { padding: 3px 10px; } .doc .tot td:last-child { text-align: right; }
.doc .tot .t td { background: #6b7178; color: #fff; font-weight: 700; padding: 7px 10px; }
.doc .summary { width: 100%; border-collapse: collapse; }
.doc .summary td { padding: 6px 4px; border-bottom: 1px solid #e6e9ed; }
.doc .summary td:last-child { text-align: right; white-space: nowrap; }
.doc .grand { display: flex; justify-content: flex-end; align-items: center; gap: 24px; margin-top: 12px; font-weight: 700; font-size: 13pt; }
.doc .pill { background: var(--accent); color: #fff; padding: 6px 16px; }
.doc .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 10px; break-inside: avoid; }
.doc .sign-line { border-bottom: 1px solid #1f2328; min-height: 54px; display: flex; align-items: flex-end; padding-bottom: 4px; }
.doc .sign-label { font-size: 8.5pt; color: #5b636e; margin-top: 3px; }
.doc .video { font-size: 9.5pt; }
.doc .tnum { font-variant-numeric: tabular-nums; }
.doc .sig { font-family: "Brush Script MT", "Segoe Script", cursive; font-size: 24pt; color: #111418; }
.doc .sig-img { max-height: 70px; }
`;

export type DocCompany = { name: string; legalName: string; phone: string; address: string; /** Contractor license, printed under the phone; blank = none. */ license: string; color: string; logo: string | null };

/** Plain text keeps its line breaks; markdown lists and bold still work. */
export function Md({ children, className = "md" }: { children: string; className?: string }) {
  if (!children.trim()) return null;
  return (
    <div className={className}>
      <ReactMarkdown>{children.replace(/\r/g, "").replace(/([^\n])\n(?!\n)/g, "$1  \n")}</ReactMarkdown>
    </div>
  );
}

export function Lines({ text }: { text: string }) {
  return (
    <>
      {text
        .split("\n")
        .filter((l) => l.trim())
        .map((l, i) => (
          <div key={i}>{l}</div>
        ))}
    </>
  );
}

/** Logo, company name, address and phone on the left; the document's name and its facts on the right. */
export function DocHead({ company, title, meta, stamp }: { company: DocCompany; title: string; meta: [string, string, boolean?][]; stamp?: { text: string; tone: "paid" | "void" | "draft" | "overdue" } }) {
  return (
    <header className="head">
      <div className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element -- printed by the PDF renderer */}
        {company.logo && <img src={company.logo} alt="" />}
        <div>
          <div className="name">{company.legalName || company.name}</div>
          <div className="muted small">
            <Lines text={company.address} />
            {company.phone && <div>{company.phone}</div>}
            {company.license && <div>License {company.license}</div>}
          </div>
        </div>
      </div>
      <div className="title">
        <h1>{title}</h1>
        <table className="meta tnum">
          <tbody>
            {meta.map(([k, v, strong]) => (
              <tr key={k} className={strong ? "strong" : undefined}>
                <td>{k}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {stamp && <div className={`stamp ${stamp.tone}`}>{stamp.text}</div>}
      </div>
    </header>
  );
}

export function PartyBox({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="box">
      <div className="label">{label}</div>
      {children}
    </div>
  );
}

/** Font, logo size and footer size from the company's PDF options (lib/company-look.ts). */
export type DocLook = { font: string; logoPx: number; footerPt: number };

export function Doc({ accent, look, children }: { accent: string; look?: DocLook; children: React.ReactNode }) {
  const vars: Record<string, string> = { "--accent": accent };
  if (look?.font) vars["--doc-font"] = look.font;
  if (look) {
    vars["--logo"] = `${look.logoPx}px`;
    vars["--foot"] = `${look.footerPt}pt`;
  }
  return (
    <main className="doc" style={vars as React.CSSProperties}>
      <style dangerouslySetInnerHTML={{ __html: DOC_CSS }} />
      {children}
    </main>
  );
}
