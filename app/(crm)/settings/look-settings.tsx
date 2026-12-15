"use client";

import { useActionState, useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { DISPLAY_FLAG_KEYS, DISPLAY_FLAG_LABEL, DOCUMENT_CATEGORIES, DOC_COLORS, DOC_FONTS, FOOTER_SIZES, LOGO_SIZES, PROPOSAL_SECTIONS, SOCIALS, TRUST_ICONS, WORK_ORDER_SHOW, documentCategoryLabel, type DocColumns, type DocStyle, type ProposalPage, type ProposalSection, type Socials } from "@/lib/company-look";
import { addCompanyDocumentAction, brandImageAction, brandLinksAction, deleteCompanyDocumentAction, docStyleAction, proposalPageAction, removeBrandImageAction } from "./look-actions";

const Ok = ({ text }: { text?: string }) =>
  text ? (
    <p role="status" className="text-sm text-emerald-700">
      {text}
    </p>
  ) : null;

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      {label}
    </label>
  );
}

const COLUMN_LABEL: Record<keyof DocColumns, string> = { note: "Item notes", qty: "Quantity", price: "Price", subtotal: "Subtotal", tax: "Tax" };

function Columns({ prefix, value, what }: { prefix: string; value: DocColumns; what: string }) {
  return (
    <fieldset>
      <legend className="label">{what} columns</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {(Object.keys(COLUMN_LABEL) as (keyof DocColumns)[]).map((k) => (
          <Check key={k} name={`${prefix}.${k}`} label={`Show ${COLUMN_LABEL[k].toLowerCase()}`} defaultChecked={value[k]} />
        ))}
      </div>
    </fieldset>
  );
}

/** Settings -> PDF options: how proposal and invoice PDFs look. */
export function DocStyleSettings({ companyId, name, style }: { companyId: string; name: string; style: DocStyle }) {
  const { state, pending, onSubmit } = useKeepForm(docStyleAction.bind(null, companyId));
  return (
    <section className="card p-4">
      <h2 className="font-semibold">{name}: PDF options</h2>
      <form onSubmit={onSubmit} className="mt-3 space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <label>
            <span className="label">Main color</span>
            <select name="color" className="input" defaultValue={style.color}>
              {Object.entries(DOC_COLORS).map(([k, f]) => (
                <option key={k} value={k}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Font</span>
            <select name="font" className="input" defaultValue={style.font}>
              {Object.entries(DOC_FONTS).map(([k, f]) => (
                <option key={k} value={k}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Logo size</span>
            <select name="logoSize" className="input" defaultValue={style.logoSize}>
              {Object.entries(LOGO_SIZES).map(([k, f]) => (
                <option key={k} value={k}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Footer text size</span>
            <select name="footerSize" className="input" defaultValue={style.footerSize}>
              {Object.entries(FOOTER_SIZES).map(([k, f]) => (
                <option key={k} value={k}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-semibold">Proposals and change orders</h3>
          <Columns prefix="quote" value={style.quote.columns} what="Line item" />
          <Check name="quote.signatureLine" label="Show signature and date lines" defaultChecked={style.quote.signatureLine} />
          <Check name="quote.links" label="Show website and social links in the footer" defaultChecked={style.quote.links} />
        </div>
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-semibold">Invoices</h3>
          <Columns prefix="invoice" value={style.invoice.columns} what="Line item" />
          <Check name="invoice.payLink" label="Show the pay online link (when online payment is on)" defaultChecked={style.invoice.payLink} />
          <Check name="invoice.links" label="Show website and social links in the footer" defaultChecked={style.invoice.links} />
          <Check name="invoice.openInvoices" label="List the customer's other open invoices" defaultChecked={style.invoice.openInvoices} />
          <p className="text-xs text-gray-500">The tax column needs a tax rate on the invoice. Without one, the subtotal column is called Amount.</p>
        </div>
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-semibold">Work orders</h3>
          <div className="grid gap-x-5 gap-y-1 sm:grid-cols-2">
            {(Object.keys(WORK_ORDER_SHOW) as (keyof typeof WORK_ORDER_SHOW)[]).map((k) => (
              <Check key={k} name={`workOrder.${k}`} label={WORK_ORDER_SHOW[k]} defaultChecked={style.workOrder[k]} />
            ))}
          </div>
          <p className="text-xs text-gray-500">For the printed work order and the crew&apos;s link. The crew&apos;s link never shows the customer&apos;s name, phone, custom fields or the job notes.</p>
        </div>
        <ErrorText text={state?.error} />
        <Ok text={state?.ok} />
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save PDF options"}
        </button>
      </form>
    </section>
  );
}

function BrandLinks({ companyId, website, reviewUrl, socials }: { companyId: string; website: string; reviewUrl: string; socials: Socials }) {
  const { state, pending, onSubmit } = useKeepForm(brandLinksAction.bind(null, companyId));
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <h3 className="text-sm font-semibold">Website, reviews and social links</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Website</span>
          <input name="website" className="input" defaultValue={website} placeholder="https://" />
        </label>
        <label>
          <span className="label">Review link (Google or other)</span>
          <input name="reviewUrl" className="input" defaultValue={reviewUrl} placeholder="https://" />
        </label>
        {(Object.entries(SOCIALS) as [keyof Socials, string][]).map(([k, label]) => (
          <label key={k}>
            <span className="label">{label}</span>
            <input name={k} className="input" defaultValue={socials[k]} placeholder="https://" />
          </label>
        ))}
      </div>
      <ErrorText text={state?.error} />
      <Ok text={state?.ok} />
      <button className="btn-secondary" disabled={pending}>
        {pending ? "Saving…" : "Save links"}
      </button>
    </form>
  );
}

function BrandPicture({ companyId, kind, label, src, name }: { companyId: string; kind: "hero" | "about"; label: string; src: string | null; name: string }) {
  const [state, action, pending] = useActionState(brandImageAction.bind(null, companyId, kind), undefined);
  return (
    <div className="space-y-2">
      <span className="label">{label}</span>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- the owner's uploaded picture
        <img src={src} alt={`${name} ${label.toLowerCase()}`} className="h-24 w-auto border bg-white object-cover" />
      ) : (
        <div className="flex h-24 w-40 items-center justify-center border border-dashed text-xs text-gray-500">No picture</div>
      )}
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input name="image" type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" aria-label={`${label} file`} />
        <button className="btn-secondary" disabled={pending}>
          {pending ? "Uploading…" : src ? "Replace" : "Upload"}
        </button>
        {src && (
          <ActionButton ask={`Remove the ${label.toLowerCase()}?`} action={removeBrandImageAction.bind(null, companyId, kind)}>
            Remove
          </ActionButton>
        )}
      </form>
      <ErrorText text={state?.error} />
      <Ok text={state?.ok} />
    </div>
  );
}

function SectionOrder({ initial }: { initial: ProposalSection[] }) {
  const [order, setOrder] = useState(initial);
  const move = (i: number, by: number) =>
    setOrder((o) => {
      const n = [...o];
      const j = i + by;
      if (j < 0 || j >= n.length) return o;
      [n[i], n[j]] = [n[j]!, n[i]!];
      return n;
    });
  return (
    <fieldset>
      <legend className="label">Section order on the customer&apos;s page (the top banner, investment and terms stay where they are)</legend>
      <ol className="divide-y border">
        {order.map((k, i) => (
          <li key={k} className="flex items-center gap-2 px-3 py-2 text-sm">
            <input type="hidden" name="order" value={k} />
            <span className="w-5 text-gray-500">{i + 1}.</span>
            <span className="flex-1">
              {PROPOSAL_SECTIONS[k].label} <span className="text-gray-500">· {PROPOSAL_SECTIONS[k].hint}</span>
            </span>
            <button type="button" className="btn-secondary px-2 py-0.5" aria-label={`Move ${PROPOSAL_SECTIONS[k].label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button type="button" className="btn-secondary px-2 py-0.5" aria-label={`Move ${PROPOSAL_SECTIONS[k].label} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
              ↓
            </button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

function PageForm({ companyId, page }: { companyId: string; page: ProposalPage }) {
  const { state, pending, onSubmit } = useKeepForm(proposalPageAction.bind(null, companyId));
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <SectionOrder initial={page.order} />

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Trust builders</legend>
        <p className="text-xs text-gray-600">Three short highlights under the banner. They show only when all three are filled in.</p>
        {page.trust.map((t, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[10rem_14rem_1fr]">
            <select name={`trust.${i}.icon`} className="input" defaultValue={t.icon ?? ""} aria-label={`Trust builder ${i + 1} icon`}>
              <option value="">Icon…</option>
              {Object.entries(TRUST_ICONS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <input name={`trust.${i}.title`} className="input" defaultValue={t.title} placeholder="Title" aria-label={`Trust builder ${i + 1} title`} maxLength={80} />
            <input name={`trust.${i}.description`} className="input" defaultValue={t.description} placeholder="Description" aria-label={`Trust builder ${i + 1} description`} maxLength={300} />
          </div>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Social proof banner</legend>
        <p className="text-xs text-gray-600">Shows only when all three are filled in.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>
            <span className="label">Projects completed</span>
            <input name="proof.projects" className="input" defaultValue={page.proof.projects} placeholder="500+" maxLength={20} />
          </label>
          <label>
            <span className="label">Years in business</span>
            <input name="proof.years" className="input" defaultValue={page.proof.years} placeholder="15" maxLength={20} />
          </label>
          <label>
            <span className="label">Customer rating</span>
            <input name="proof.rating" className="input" defaultValue={page.proof.rating} placeholder="4.9" maxLength={20} />
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">About us</legend>
        <Check name="about.on" label="Show the About us section" defaultChecked={page.about.on} />
        <label className="block">
          <span className="label">Heading</span>
          <input name="about.heading" className="input" defaultValue={page.about.heading} placeholder="About us" maxLength={120} />
        </label>
        <label className="block">
          <span className="label">Text</span>
          <textarea name="about.body" rows={5} className="input" defaultValue={page.about.body} maxLength={10_000} />
        </label>
      </fieldset>

      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">New proposals start with</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {DISPLAY_FLAG_KEYS.map((k) => (
            <Check key={k} name={`defaults.${k}`} label={DISPLAY_FLAG_LABEL[k]} defaultChecked={page.defaults[k]} />
          ))}
        </div>
      </fieldset>

      <ErrorText text={state?.error} />
      <Ok text={state?.ok} />
      <button className="btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save proposal page"}
      </button>
    </form>
  );
}

type Doc = { id: string; category: string; name: string; contentType: string };

function CompanyDocuments({ companyId, documents }: { companyId: string; documents: Doc[] }) {
  const { state, pending, onSubmit } = useKeepForm(addCompanyDocumentAction.bind(null, companyId));
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">Company documents</h3>
      <p className="text-xs text-gray-600">Insurance, warranty, W-9 and the like. Customers can open them from every proposal.</p>
      {documents.length === 0 ? (
        <p className="text-sm text-gray-600">No documents yet.</p>
      ) : (
        <ul className="divide-y border">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-32 text-gray-600">{documentCategoryLabel(d.category)}</span>
              <a className="flex-1 underline" href={`/company-documents/${d.id}`} target="_blank" rel="noreferrer">
                {d.name}
              </a>
              <ActionButton ask={`Remove ${d.name}?`} action={deleteCompanyDocumentAction.bind(null, d.id)}>
                Remove
              </ActionButton>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} className="grid gap-2 sm:grid-cols-[12rem_1fr_auto_auto] sm:items-end">
        <label>
          <span className="label">Category</span>
          <select name="category" className="input" defaultValue="insurance">
            {Object.entries(DOCUMENT_CATEGORIES).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Name (optional)</span>
          <input name="name" className="input" maxLength={200} placeholder="Uses the file name" />
        </label>
        <input name="file" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="text-sm" aria-label="Document file" />
        <button className="btn-secondary" disabled={pending}>
          {pending ? "Adding…" : "Add document"}
        </button>
      </form>
      <ErrorText text={state?.error} />
      <Ok text={state?.ok} />
    </div>
  );
}

/** Settings -> Proposal page: what customers see on their proposal link. */
export function ProposalPageSettings(props: { companyId: string; name: string; website: string; reviewUrl: string; socials: Socials; page: ProposalPage; hero: string | null; aboutPhoto: string | null; documents: Doc[] }) {
  const { companyId, name } = props;
  return (
    <section className="card space-y-6 p-4">
      <h2 className="font-semibold">{name}: proposal page</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <BrandPicture companyId={companyId} kind="hero" label="Top banner picture" src={props.hero} name={name} />
        <BrandPicture companyId={companyId} kind="about" label="About us picture" src={props.aboutPhoto} name={name} />
      </div>
      <div className="border-t pt-4">
        <PageForm companyId={companyId} page={props.page} />
      </div>
      <div className="border-t pt-4">
        <BrandLinks companyId={companyId} website={props.website} reviewUrl={props.reviewUrl} socials={props.socials} />
      </div>
      <div className="border-t pt-4">
        <CompanyDocuments companyId={companyId} documents={props.documents} />
      </div>
    </section>
  );
}
