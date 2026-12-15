import { Field } from "@/components/ui/form-dialog";
import { contactKindOptions } from "@/lib/customer-source";

export type CustomerValues = {
  name: string;
  phone: string;
  email: string;
  type: "residential" | "commercial";
  notes: string;
  tags: string;
  billTo: string;
  referredBy: string;
  doNotService: boolean;
  doNotServiceReason: string;
  contactKind?: string;
  leadSource?: string;
  ownerId?: string;
  website?: string;
  fax?: string;
  emailLabel?: string;
  phoneLabel?: string;
};

/** Bulldog's contact settings (DripJobs style): shown when `extra` is given. */
export type ContactExtras = { sources: string[]; owners: { id: string; name: string }[]; /** The owner's own contact types. */ kinds?: string[] };

/** Shared by Add customer and Edit customer. */
export function CustomerFields({ c, extra }: { c?: CustomerValues; extra?: ContactExtras }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" name="name" required maxLength={200} defaultValue={c?.name} />
      <label>
        <span className="label">Type</span>
        <select name="type" className="input" defaultValue={c?.type ?? "residential"}>
          <option value="residential">Home</option>
          <option value="commercial">Business</option>
        </select>
      </label>
      <Field label="Mobile phone" name="phone" type="tel" defaultValue={c?.phone} />
      {extra && <Field label="Phone label" name="phoneLabel" maxLength={40} defaultValue={c?.phoneLabel} placeholder="Mobile, Work, etc." />}
      <Field label="Email" name="email" type="email" defaultValue={c?.email} />
      {extra && <Field label="Email label" name="emailLabel" maxLength={40} defaultValue={c?.emailLabel} placeholder="Personal, Work, etc." />}
      {extra && (
        <>
          <label>
            <span className="label">Contact type</span>
            <select name="contactKind" className="input" defaultValue={c?.contactKind ?? ""}>
              <option value="">Same as Type</option>
              {contactKindOptions(extra.kinds, c?.contactKind).map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Lead source</span>
            <input name="leadSource" className="input" list={extra.sources.length ? "contact-sources" : undefined} defaultValue={c?.leadSource} maxLength={200} placeholder="Website, Thumbtack, referral…" autoComplete="off" />
            {extra.sources.length > 0 && (
              <datalist id="contact-sources">
                {extra.sources.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            )}
          </label>
          <label>
            <span className="label">Salesperson (deal owner)</span>
            <select name="ownerId" className="input" defaultValue={c?.ownerId ?? ""}>
              <option value="">Nobody</option>
              {extra.owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <Field label="Website" name="website" maxLength={300} defaultValue={c?.website} placeholder="example.com" />
          <Field label="Fax" name="fax" maxLength={40} defaultValue={c?.fax} />
        </>
      )}
      <Field label="Tags, separated by commas" name="tags" maxLength={500} defaultValue={c?.tags} placeholder="Landlord, VIP" />
      <Field label="Referred by" name="referredBy" maxLength={200} defaultValue={c?.referredBy} />
      <label className="sm:col-span-2">
        <span className="label">Bill to, if it isn&apos;t them</span>
        <textarea name="billTo" rows={2} maxLength={500} className="input" defaultValue={c?.billTo} />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Notes</span>
        <textarea name="notes" rows={3} maxLength={10000} className="input" defaultValue={c?.notes} />
      </label>
      {c && (
        <div className="space-y-2 sm:col-span-2">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" name="doNotService" defaultChecked={c.doNotService} /> Do not service
          </label>
          <Field label="Why not" name="doNotServiceReason" maxLength={500} defaultValue={c.doNotServiceReason} />
        </div>
      )}
    </div>
  );
}
