import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { DEFAULT_DESCRIPTION, DEFAULT_PHOTOS_LABEL, DEFAULT_TITLE } from "@/lib/booking-form";
import { SOCIALS, socialsOf, type Socials } from "@/lib/company-look";
import { formatPhone } from "@/lib/phone";
import { publicBookingForm } from "@/lib/services/booking-forms";
import { addDaysYmd, easternYmd } from "@/lib/services/dispatch";
import { RequestForm } from "./request-form";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Request an appointment | Bulldog Remodel Group" }, robots: { index: false, follow: false }, icons: iconsFor("remodel") };

/** A Bulldog booking form, by its public link; ?embed=1 inside another website. */
export default async function BookingFormPage({ params, searchParams }: PageProps<"/book/[slug]">) {
  const { slug } = await params;
  const embedded = (await searchParams).embed === "1";
  const found = await publicBookingForm(slug);
  if (!found) {
    return (
      <main data-theme="remodel" className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">This form isn&apos;t available</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or give us a call to set up your appointment.</p>
      </main>
    );
  }
  const { form, questions, sources } = found;
  const { company } = form;
  const today = easternYmd(new Date());
  const socials = socialsOf(company.socials);
  const links = form.showSocials
    ? [...(company.website ? [{ label: "Website", href: company.website }] : []), ...(Object.entries(SOCIALS) as [keyof Socials, string][]).flatMap(([k, label]) => (socials[k] ? [{ label, href: socials[k] }] : []))]
    : [];
  return (
    <div data-theme="remodel" className={embedded ? "bg-plate" : "min-h-screen bg-paper px-4 py-6 sm:py-10"}>
      <main className="mx-auto w-full max-w-3xl">
        {!embedded && (
          <div className="mb-5 text-center">
            {company.logoPath ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/brand/logo?company=${company.id}&v=${company.logoVersion}`} alt={company.name} className="mx-auto max-h-28 w-auto" />
            ) : (
              <p className="text-xl font-semibold">{company.name}</p>
            )}
          </div>
        )}
        <div className={embedded ? "" : "border border-ink bg-plate"}>
          <header className="bg-brand px-5 py-5 text-paper sm:px-8">
            <h1 className="text-2xl font-semibold text-paper">{form.title || DEFAULT_TITLE}</h1>
            <p className="mt-1 text-sm whitespace-pre-line">{form.description || DEFAULT_DESCRIPTION}</p>
          </header>
          <RequestForm
            slug={slug}
            company={company.name}
            questions={questions}
            sources={sources}
            showDetails={!form.hideDetails}
            showDates={!form.hideDates}
            days={form.days}
            minDate={addDaysYmd(today, 1)}
            maxDate={addDaysYmd(today, 365)}
            photos={form.allowPhotos ? { label: form.photosLabel || DEFAULT_PHOTOS_LABEL, required: form.requirePhotos } : null}
          />
          <footer className="space-y-3 border-t border-rule px-5 py-5 text-center text-sm text-gray-600 sm:px-8">
            {form.showCompany && (
              <p>
                {company.name}
                {company.address && <span className="block">{company.address}</span>}
                {company.phone && (
                  <a href={`tel:${company.phone}`} className="block underline">
                    {formatPhone(company.phone)}
                  </a>
                )}
              </p>
            )}
            {links.length > 0 && (
              <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2">
                {links.map((l) => (
                  <li key={l.label}>
                    <a href={l.href} target="_blank" rel="noreferrer" className="underline">
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <p className="flex justify-center gap-4">
              <a href={`/book/${slug}/terms`} target="_blank" className="underline">
                Terms
              </a>
              <a href={`/book/${slug}/privacy`} target="_blank" className="underline">
                Privacy
              </a>
            </p>
          </footer>
        </div>
      </main>
    </div>
  );
}
