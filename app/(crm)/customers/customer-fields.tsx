import { Field } from "@/components/ui/form-dialog";

export type CustomerValues = { name: string; phone: string; email: string; type: "residential" | "commercial"; notes: string; tags: string; billTo: string; referredBy: string; doNotService: boolean; doNotServiceReason: string };

/** Shared by Add customer and Edit customer. */
export function CustomerFields({ c }: { c?: CustomerValues }) {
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
      <Field label="Email" name="email" type="email" defaultValue={c?.email} />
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
