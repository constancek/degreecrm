import { IconCalendarPlus } from "@/components/portal/icons";
import { PortalShell } from "@/components/portal/portal-shell";
import { DEFAULT_PHOTOS_LABEL } from "@/lib/booking-form";
import { addDaysYmd, easternYmd } from "@/lib/services/dispatch";
import { portalAppointment } from "@/lib/services/portal";
import { RequestForm } from "@/app/book/[slug]/request-form";
import { PortalNotFound, portalMetadata } from "../portal-parts";

export const metadata = portalMetadata("Request Appointment");

/** Request Appointment inside the portal: the default booking form, already filled in with the customer's details. */
export default async function PortalAppointment({ params }: PageProps<"/portal/[token]/appointment">) {
  const { token } = await params;
  const a = await portalAppointment(token);
  if (!a) return <PortalNotFound />;
  const today = easternYmd(new Date());
  return (
    <PortalShell frame={a.portal.frame} active="appointment">
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
        <header className="px-5 py-4 text-white sm:px-6" style={{ backgroundColor: "var(--color-brand)" }}>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-white">
            <IconCalendarPlus className="size-5" /> Appointment Request
          </h1>
          <p className="mt-1 text-sm text-white/80">Fill out the form below to request an appointment with us. We will contact you to confirm the appointment.</p>
        </header>
        {a.found && a.slug ? (
          <RequestForm
            slug={a.slug}
            company={a.portal.frame.company.name}
            questions={a.found.questions}
            sources={a.found.sources}
            showDetails={!a.found.form.hideDetails}
            showDates={!a.found.form.hideDates}
            days={a.found.form.days}
            minDate={addDaysYmd(today, 1)}
            maxDate={addDaysYmd(today, 365)}
            photos={a.found.form.allowPhotos ? { label: a.found.form.photosLabel || DEFAULT_PHOTOS_LABEL, required: a.found.form.requirePhotos } : null}
            prefill={a.prefill}
          />
        ) : (
          <p className="p-6 text-sm text-gray-600">Online booking isn&apos;t open right now. Please call us to set up your appointment.</p>
        )}
      </div>
    </PortalShell>
  );
}
