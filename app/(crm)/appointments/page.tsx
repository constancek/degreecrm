import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { formatPhone } from "@/lib/phone";
import { dealAppointments } from "@/lib/services/deals";
import { easternMidnight, easternYmd } from "@/lib/services/dispatch";

export const metadata: Metadata = { title: "Appointments" };

const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/** Bulldog: every deal with an appointment (estimates, design meetings), by day. Set one from the deal's page. */
export default async function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/calendar");
  const when = (await searchParams).show === "past" ? "past" : "upcoming";
  const today = easternYmd(new Date());
  const rows = await dealAppointments(user, current.id, when, easternMidnight(today));
  const days = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = easternYmd(r.appointmentAt!);
    days.set(k, [...(days.get(k) ?? []), r]);
  }
  const pill = (on: boolean) => `px-4 py-2 ${on ? "bg-gray-100 font-semibold" : "hover:bg-gray-50"}`;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
      <h1 className="text-3xl font-semibold tracking-tight">Appointments</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Which appointments" className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white text-sm">
          <Link href="/appointments" aria-current={when === "upcoming" ? "page" : undefined} className={pill(when === "upcoming")}>
            Coming up
          </Link>
          <Link href="/appointments?show=past" aria-current={when === "past" ? "page" : undefined} className={`border-l border-gray-200 ${pill(when === "past")}`}>
            Past 60 days
          </Link>
        </nav>
        <p className="text-sm text-gray-500">Set or change an appointment on the deal&apos;s page.</p>
      </div>
      {rows.length === 0 ? (
        <p className="card p-6 text-center text-gray-500">{when === "upcoming" ? "No appointments coming up." : "No appointments in the last 60 days."}</p>
      ) : (
        [...days].map(([day, list]) => (
          <section key={day} aria-label={dayFmt.format(list[0]!.appointmentAt!)} className="card p-4">
            <h2 className="font-semibold">
              {day === today ? "Today · " : ""}
              {dayFmt.format(list[0]!.appointmentAt!)}
            </h2>
            <ul className="mt-2 divide-y divide-gray-100">
              {list.map((d) => (
                <li key={d.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="w-20 shrink-0 font-semibold tabular-nums">{timeFmt.format(d.appointmentAt!)}</span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/sales/${d.id}`} className="font-medium text-brand hover:underline">
                      {d.title}
                    </Link>
                    <p className="text-gray-600">
                      {[d.appointmentType || "Appointment", d.customer.name, d.customer.phone && formatPhone(d.customer.phone), d.property && `${d.property.street}, ${d.property.city}`].filter(Boolean).join(" · ")}
                    </p>
                    {d.appointmentWith && <p className="text-xs text-gray-500">With {d.appointmentWith}</p>}
                  </div>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{DEAL_STAGE_LABEL[d.stage]}</span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
