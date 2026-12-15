import { TIMES_OF_DAY } from "@/lib/booking-form";
import { formatDateTime, formatYmd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { dealRequest } from "@/lib/services/booking-forms";

/** What the customer wrote on the booking form this deal came from; nothing for other deals. */
export async function RequestCard({ dealId }: { dealId: string }) {
  const r = await dealRequest(dealId);
  if (!r) return null;
  const rows: [string, string][] = [
    ["Preferred date", r.preferredDate ? formatYmd(r.preferredDate) : ""],
    ["Alternate date", r.alternateDate ? formatYmd(r.alternateDate) : ""],
    ["Time of day", r.times.map((t) => TIMES_OF_DAY[t as keyof typeof TIMES_OF_DAY] ?? t).join(", ")],
    ...r.answers.map((a): [string, string] => [a.prompt, a.answer]),
    ["Texts", r.smsConsent ? "Agreed to texts" : "Didn't agree to texts"],
  ];
  // The form never changes a known contact, so point out what was typed differently.
  const differs = [
    r.name.toLowerCase() !== r.customer.name.toLowerCase() && r.name,
    r.phone !== r.customer.phone && formatPhone(r.phone),
    r.email !== r.customer.email?.toLowerCase() && r.email,
  ].filter(Boolean);
  return (
    <section aria-label="Appointment request" className="border-t border-gray-200 pt-4 text-sm">
      <h2 className="font-semibold text-gray-900">Appointment request</h2>
      <p className="text-gray-600">
        {r.formName}, {formatDateTime(r.createdAt)}
      </p>
      <dl className="mt-2 space-y-2">
        {rows
          .filter(([, v]) => v)
          .map(([k, v], i) => (
            <div key={i}>
              <dt className="text-gray-600">{k}</dt>
              <dd className="font-medium break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {differs.length > 0 && <p className="mt-3 border border-amber-300 bg-amber-50 p-2 text-amber-900">Different from the contact: they typed {differs.join(", ")}. The contact wasn&apos;t changed.</p>}
    </section>
  );
}
