import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { ActionButton } from "@/components/ui/action-button";
import { CopyLink } from "@/components/ui/copy-link";
import { FormDialog } from "@/components/ui/form-dialog";
import { QUESTION_TYPES, buttonCode, embedCode } from "@/lib/booking-form";
import { requireOwner } from "@/lib/session";
import { NotFoundError } from "@/lib/services/actor";
import { getBookingForm } from "@/lib/services/booking-forms";
import { deleteQuestionAction, saveBookingFormAction, saveQuestionAction, sendFormCodeAction } from "../../../booking-form-actions";
import { BookingFormSettingsForm, CodeBox, QuestionFields } from "./editor";

export const metadata: Metadata = { title: "Booking form" };

/** One Bulldog booking form: its settings, questions, link, QR code and website code. */
export default async function BookingFormPage({ params }: PageProps<"/settings/booking/[id]">) {
  const user = await requireOwner();
  const { id } = await params;
  const f = await getBookingForm(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const qr = await QRCode.toDataURL(f.url, { width: 600, margin: 2 });
  return (
    <div className="space-y-4">
      <div>
        <Link href="/settings?section=booking" className="text-sm text-brand hover:underline">
          All booking forms
        </Link>
        <h2 className="mt-1 text-xl font-semibold">{f.name}</h2>
      </div>

      <section aria-label="Customer booking link" className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Customer booking link</h3>
          <a href={f.url} target="_blank" rel="noreferrer" className="text-sm text-brand hover:underline">
            View booking page
          </a>
        </div>
        <CopyLink link={f.url} label="Customer booking link" />
        <div className="flex flex-wrap items-end gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code that opens the booking form" className="size-36 border border-gray-200" />
          <a href={qr} download={`booking-form-${f.slug}.png`} className="btn-secondary">
            Download QR code
          </a>
        </div>
      </section>

      <BookingFormSettingsForm
        key={f.updatedAt.toISOString()}
        action={saveBookingFormAction.bind(null, f.id)}
        sequences={f.sequences}
        f={{
          name: f.name,
          slug: f.slug,
          title: f.title,
          description: f.description,
          hideDetails: f.hideDetails,
          hideDates: f.hideDates,
          allowPhotos: f.allowPhotos,
          requirePhotos: f.requirePhotos,
          photosLabel: f.photosLabel,
          showSocials: f.showSocials,
          showCompany: f.showCompany,
          leadSource: f.leadSource,
          thankYouUrl: f.thankYouUrl,
          dripSequenceId: f.dripSequenceId,
          days: f.days,
        }}
      />

      <section aria-label="Custom questions" className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Custom questions</h3>
          <FormDialog button="Add Question" title="Add Question" action={saveQuestionAction.bind(null, f.id, null)}>
            <QuestionFields />
          </FormDialog>
        </div>
        {f.questions.length === 0 ? (
          <p className="text-sm text-gray-600">No questions of your own yet.</p>
        ) : (
          <ul className="divide-y divide-gray-200">
            {f.questions.map((q) => (
              <li key={q.id} aria-label={q.prompt} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="font-medium">{q.prompt}</p>
                  <p className="text-gray-600">
                    {QUESTION_TYPES[q.type]}
                    {q.required ? ", required" : ", optional"}
                    {q.choices.length > 0 && `: ${q.choices.join(", ")}`}
                  </p>
                </div>
                <FormDialog button="Edit" title="Edit Question" action={saveQuestionAction.bind(null, f.id, q.id)}>
                  <QuestionFields q={q} />
                </FormDialog>
                <ActionButton action={deleteQuestionAction.bind(null, f.id, q.id)} ask={`Delete "${q.prompt}"? Answers already given stay on their deals.`}>
                  Delete
                </ActionButton>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Website code" className="card space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Put it on your website</h3>
          <FormDialog button="Send to Developer" title="Send to Developer" submit="Send" action={sendFormCodeAction.bind(null, f.id)}>
            <p className="text-sm text-gray-600">Emails the codes and the link below to whoever looks after your website.</p>
            <label className="block">
              <span className="label">Developer&apos;s email</span>
              <input name="to" type="email" required className="input" />
            </label>
            <label className="block">
              <span className="label">Note (optional)</span>
              <textarea name="note" rows={3} maxLength={2000} className="input" />
            </label>
          </FormDialog>
        </div>
        <CodeBox label="Embed code" hint="Shows the whole form inside a page." code={embedCode(f.url)} />
        <CodeBox label="Book Now button" hint="A button that opens the form." code={buttonCode(f.url)} />
      </section>
    </div>
  );
}
