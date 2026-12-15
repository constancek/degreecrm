import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { ESTIMATE_TYPE, eventChipStyle, eventColorName } from "@/lib/appointment-types";
import { formatPhone } from "@/lib/phone";
import { NotFoundError } from "@/lib/services/actor";
import { appSettingsOf } from "@/lib/services/app-settings";
import { getAppointment } from "@/lib/services/appointments";
import { easternYmd } from "@/lib/services/dispatch";
import { scheduleUsers } from "@/lib/services/job-schedule";
import { deleteAppointmentAction, updateAppointmentAction } from "../../appointment-actions";
import { EditAppointmentFields } from "../edit-fields";

export const metadata: Metadata = { title: "Appointment" };

const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const HHMM = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const SENT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

/** One appointment (not an On-Site Estimate, which lives on its deal): details, change, delete, confirmations sent. */
export default async function AppointmentPage({ params }: PageProps<"/appointments/[id]">) {
  const { id } = await params;
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/calendar");
  const a = await getAppointment(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [users, settings] = await Promise.all([scheduleUsers(user, a.companyId), appSettingsOf(a.companyId)]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
      <Link href={`/appointments?date=${easternYmd(a.start)}`} className="text-sm text-brand hover:underline">
        ‹ Appointments
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{a.type}</h1>
          <p className="text-gray-600">
            <Link href={`/customers/${a.customer.id}`} className="text-brand hover:underline">
              {a.customer.name}
            </Link>
            {a.customer.business && (
              <>
                {" "}
                of{" "}
                <Link href={`/businesses/${a.customer.business.id}`} className="text-brand hover:underline">
                  {a.customer.business.legalName}
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <FormDialog button="Edit" title="Edit appointment" wide action={updateAppointmentAction.bind(null, a.id)}>
            <EditAppointmentFields
              type={a.type}
              types={settings.eventTypes.map((t) => t.name).filter((t) => t !== ESTIMATE_TYPE)}
              color={a.color}
              userId={a.userId ?? ""}
              users={users}
              date={easternYmd(a.start)}
              start={HHMM.format(a.start)}
              end={HHMM.format(a.end)}
              address={{ street: a.street, unit: a.unit, city: a.city, state: a.state, zip: a.zip }}
              details={a.details}
            />
          </FormDialog>
          <ActionButton
            action={deleteAppointmentAction.bind(null, a.id)}
            ask="Delete this appointment? It comes off the calendar (and their Google Calendar). Nothing is sent to the customer."
          >
            Delete
          </ActionButton>
        </div>
      </div>

      <section aria-label="Appointment details" className="card space-y-3 p-4 text-sm">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
          <dt className="text-gray-600">When</dt>
          <dd className="font-medium">
            {WHEN.format(a.start)}, {TIME.format(a.start)} to {TIME.format(a.end)}
          </dd>
          <dt className="text-gray-600">Event color</dt>
          <dd>
            <span className="inline-block border-l-4 px-2" style={eventChipStyle(a.color)}>
              {eventColorName(a.color)}
            </span>
          </dd>
          <dt className="text-gray-600">Assigned to</dt>
          <dd>{a.user?.name ?? "Nobody yet"}</dd>
          <dt className="text-gray-600">Address</dt>
          <dd>{a.address || "None"}</dd>
          <dt className="text-gray-600">Phone</dt>
          <dd>{a.customer.phone ? formatPhone(a.customer.phone) : "None"}</dd>
          <dt className="text-gray-600">Email</dt>
          <dd>{a.customer.email ?? "None"}</dd>
          <dt className="text-gray-600">Details</dt>
          <dd className="whitespace-pre-wrap">{a.details || "None"}</dd>
          <dt className="text-gray-600">Google Calendar</dt>
          <dd>
            {a.syncState === "synced"
              ? "In their Google Calendar"
              : a.syncState === "skipped"
                ? (a.syncError ?? "Not copied")
                : a.syncState === "error"
                  ? "Copy failed; retrying"
                  : a.syncState === "pending"
                    ? "Copying…"
                    : "Not copied"}
          </dd>
          <dt className="text-gray-600">Made by</dt>
          <dd>{a.createdByName || "Unknown"}</dd>
        </dl>
      </section>

      <section aria-label="Confirmations" className="card p-4 text-sm">
        <h2 className="font-semibold">Confirmations sent</h2>
        {a.messages.length === 0 ? (
          <p className="mt-1 text-gray-500">None. Tick Send Email or Send SMS on a new appointment to confirm it with the customer.</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-100">
            {a.messages.map((m) => (
              <li key={m.id} className="py-2">
                <span className="font-medium">{m.channel === "email" ? "Email" : "Text"}</span> to {m.to}, {SENT.format(m.createdAt)}:{" "}
                {m.status === "sent" ? <span className="text-green-700">sent</span> : <span className="text-red-700">not sent ({m.error})</span>}
                <p className="mt-1 whitespace-pre-wrap text-gray-600">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
