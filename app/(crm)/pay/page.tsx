import type { Metadata } from "next";
import Link from "next/link";
import { companyScope } from "@/lib/company-scope";
import { PAYOUT_LABEL } from "@/lib/crew-labels";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { easternYmd } from "@/lib/services/dispatch";
import { crewOptions, listCrewPayments, unpaidWork, yearTotals } from "@/lib/services/work";
import { threshold1099Cents } from "@/lib/work-labels";
import { DeletePaymentButton, OtherPaymentButton, PayPerson } from "./pay-parts";

export const metadata: Metadata = { title: "Pay" };
const money = (c: number) => formatCents(c, { cents: true });

export default async function PayPage({ searchParams }: PageProps<"/pay">) {
  const { user, current } = await companyScope();
  const today = easternYmd(new Date());
  const thisYear = Number(today.slice(0, 4));
  const asked = Number((await searchParams).year);
  const year = Number.isInteger(asked) && asked >= 2020 && asked <= thisYear ? asked : thisYear;
  const [people, payments, totals, crew] = await Promise.all([unpaidWork(user, current.id), listCrewPayments(user, current.id, year), yearTotals(user, current.id, year), crewOptions(user, current.id)]);
  const owner = user.role === "owner";
  const owed = people.reduce((s, p) => s + p.totalCents, 0);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pay</h1>
          <p className="text-sm text-gray-600">{owed ? `${money(owed)} of ${current.shortName} crew work isn't paid yet.` : `All logged ${current.shortName} crew work is paid.`}</p>
        </div>
        {owner && crew.length > 0 && <OtherPaymentButton companyId={current.id} crew={crew} today={today} />}
      </div>

      {people.map((p) => (
        <PayPerson
          key={p.worker.id}
          companyId={current.id}
          today={today}
          canPay={owner}
          person={{
            id: p.worker.id,
            name: `${p.worker.firstName} ${p.worker.lastName}`,
            method: p.worker.payout?.method ?? null,
            payTo: p.worker.payout ? [PAYOUT_LABEL[p.worker.payout.method], p.worker.payout.handle || p.worker.payout.mailAddress || (p.worker.payout.accountLast4 && `${p.worker.payout.bankName} account ending ${p.worker.payout.accountLast4}`)].filter(Boolean).join(": ") : "",
            warning: !p.worker.w9 ? "No W-9 on file yet. Get it before paying." : p.worker.w9.backupWithholding ? "The IRS told them they're subject to backup withholding. Ask your accountant before paying." : "",
            entries: p.entries,
          }}
        />
      ))}

      <section className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{year} totals for 1099s</h2>
          <nav aria-label="Year" className="flex items-center gap-3 text-sm">
            {[thisYear - 1, thisYear].map((y) => (
              <Link key={y} href={y === thisYear ? "/pay" : `/pay?year=${y}`} aria-current={y === year ? "page" : undefined} className={y === year ? "font-semibold" : "text-brand underline"}>
                {y}
              </Link>
            ))}
            {owner && totals.length > 0 && (
              <a href={`/pay/totals?year=${year}`} className="btn-secondary">
                Download
              </a>
            )}
          </nav>
        </div>
        {totals.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">No payments recorded in {year}.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-gray-600">
                <tr>
                  <th className="py-2 pr-4 font-medium">Person</th>
                  <th className="py-2 pr-4 text-right font-medium">Paid in {year}</th>
                  <th className="py-2 pr-4 font-medium">1099-NEC</th>
                  <th className="py-2 font-medium">W-9</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {totals.map((t) => (
                  <tr key={t.workerId}>
                    <td className="py-2 pr-4">
                      <Link href={`/crew/${t.workerId}`} className="text-brand hover:underline">
                        {t.name}
                      </Link>
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">{money(t.totalCents)}</td>
                    <td className="py-2 pr-4">{t.needs1099 ? "Yes" : t.corporation ? "No, corporation" : "Not yet"}</td>
                    <td className={`py-2 ${t.w9 ? "" : "font-medium text-red-700"}`}>{t.w9 ? "On file" : "Missing"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-gray-500">
          Counts payments recorded here at {formatCents(threshold1099Cents(year))} or more for {year}. {year > 2026 && "The IRS adjusts that amount each year. "}Your accountant makes the final call.
        </p>
      </section>

      <section className="card p-4">
        <h2 className="font-semibold">Payments in {year}</h2>
        {payments.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">None yet.</p>
        ) : (
          <ul className="mt-2 divide-y text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="w-16 text-gray-600">{formatYmd(p.paidOn)}</span>
                <span>
                  {p.worker.firstName} {p.worker.lastName}
                  <span className="block text-xs text-gray-500">
                    {[PAYOUT_LABEL[p.method], p.reference, p._count.entries ? `${p._count.entries} work ${p._count.entries === 1 ? "entry" : "entries"}` : "not tied to logged work", p.note].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="ml-auto tabular-nums">{money(p.amountCents)}</span>
                {owner && <DeletePaymentButton id={p.id} label={`${p.worker.firstName} ${p.worker.lastName}, ${money(p.amountCents)}`} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
