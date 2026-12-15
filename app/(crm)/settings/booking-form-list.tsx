import Link from "next/link";
import { ActionButton } from "@/components/ui/action-button";
import { CopyLink } from "@/components/ui/copy-link";
import { FormDialog } from "@/components/ui/form-dialog";
import { createBookingFormAction, deleteBookingFormAction, duplicateBookingFormAction } from "../booking-form-actions";

type Form = { id: string; name: string; isDefault: boolean; url: string; submissions: number };

const NameField = ({ value }: { value?: string }) => (
  <label className="block">
    <span className="label">Form name</span>
    <input name="name" required maxLength={100} defaultValue={value} className="input" />
    <span className="mt-1 block text-xs text-gray-600">Only the office sees this.</span>
  </label>
);

/** Settings -> Booking forms (DripJobs "Booking Forms"). */
export function BookingFormList({ companyId, name, forms }: { companyId: string; name: string; forms: Form[] }) {
  return (
    <section aria-label={`${name} booking forms`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-xl">
          <h2 className="font-semibold">{name}: booking forms</h2>
          <p className="text-sm text-gray-600">Customers request an appointment from a link or your website. Each request makes the contact and a deal in Estimate Requested.</p>
        </div>
        <FormDialog button="Add Booking Form" title="Add Booking Form" submit="Add" className="btn-primary" action={createBookingFormAction.bind(null, companyId)}>
          <NameField />
        </FormDialog>
      </div>
      {forms.length === 0 ? (
        <p className="text-sm text-gray-600">No forms yet. The first one becomes the default, and customers can open it from their portal.</p>
      ) : (
        <ul className="divide-y divide-gray-200">
          {forms.map((f) => (
            <li key={f.id} aria-label={f.name} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="font-medium">{f.name}</span>
                {f.isDefault && <span className="text-sm text-gray-600">Default</span>}
                <span className="text-sm text-gray-600 tabular-nums">
                  {f.submissions} {f.submissions === 1 ? "submission" : "submissions"}
                </span>
                <span className="flex flex-wrap gap-2 sm:ml-auto">
                  <Link href={`/settings/booking/${f.id}`} className="btn-secondary">
                    Edit
                  </Link>
                  <FormDialog button="Duplicate" title={`Duplicate ${f.name}`} submit="Create Duplicate" action={duplicateBookingFormAction.bind(null, f.id)}>
                    <NameField value={`${f.name} copy`} />
                  </FormDialog>
                  {!f.isDefault && (
                    <ActionButton action={deleteBookingFormAction.bind(null, f.id)} ask={`Delete ${f.name}? Its link stops working. Requests that came from it stay.`}>
                      Delete
                    </ActionButton>
                  )}
                </span>
              </div>
              <CopyLink link={f.url} label={`Link to ${f.name}`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
