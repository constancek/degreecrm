import { notFound } from "next/navigation";
import { formatPhone } from "@/lib/phone";
import { publicBookingForm } from "@/lib/services/booking-forms";

export async function formCompany(slug: string) {
  const found = await publicBookingForm(slug);
  if (!found) notFound();
  const c = found.form.company;
  return { name: c.name, address: c.address, email: c.replyEmail, phone: formatPhone(c.phone) };
}
export type PolicyCompany = Awaited<ReturnType<typeof formCompany>>;

/** Frame of the two policy pages behind a booking form (Degree has its own at /privacy and /terms-of-service). */
export function Policy({ company, title, sections }: { company: PolicyCompany; title: string; sections: { heading: string; body: React.ReactNode }[] }) {
  return (
    <main data-theme="remodel" className="mx-auto w-full max-w-3xl flex-1 bg-plate px-5 py-10 sm:px-10">
      <p className="text-sm font-semibold text-brand">{company.name}</p>
      <h1 className="mt-2 text-3xl font-semibold text-balance">{title}</h1>
      <p className="mt-2 text-sm text-gray-600">Effective December 14, 2026</p>
      <div className="mt-8 space-y-7 text-base leading-7 [&_li]:mt-1 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-6">
        {[...sections, { heading: "Contact us", body: <Contact company={company} /> }].map((s) => (
          <section key={s.heading}>
            <h2 className="text-xl font-semibold">{s.heading}</h2>
            <div className="mt-1">{s.body}</div>
          </section>
        ))}
      </div>
    </main>
  );
}

const Contact = ({ company }: { company: PolicyCompany }) => (
  <address className="whitespace-pre-line not-italic">{[company.name, company.address, company.email, company.phone].filter(Boolean).join("\n")}</address>
);
