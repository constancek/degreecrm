import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { Policy, formCompany } from "../policy";

export const metadata: Metadata = { title: { absolute: "Terms and Conditions | Bulldog Remodel Group" }, icons: iconsFor("remodel") };

/** Terms for using a Bulldog booking form and Bulldog's customer pages. The work itself is covered by the proposal. */
export default async function BookingTermsPage({ params }: PageProps<"/book/[slug]/terms">) {
  const c = await formCompany((await params).slug);
  return (
    <Policy
      company={c}
      title="Terms and Conditions"
      sections={[
        { heading: "What these terms cover", body: <p>These terms cover using our appointment request form and customer pages. Work you hire {c.name} for is covered by the proposal you approve and the terms shown on it. If the two differ, the proposal controls the work.</p> },
        { heading: "Appointment requests", body: <p>The form asks for dates that suit you. It isn&apos;t an appointment until we contact you and confirm one. Please give correct contact details and a correct project address. Sending a request doesn&apos;t commit you to hire us.</p> },
        { heading: "Photos and details you send", body: <p>Send only photos you&apos;re allowed to share. We use them to understand your project and prepare your proposal.</p> },
        { heading: "Text messages", body: <p>If you agree to texts, we send project updates and appointment reminders. Message frequency varies, and message and data rates may apply. Reply STOP to opt out or HELP for help. Agreeing to texts isn&apos;t a condition of buying anything.</p> },
        { heading: "Private links", body: <p>Links to your proposals, invoices and customer page are private to you. Anyone who has a link can open it, so share it only with people you want to see it.</p> },
        { heading: "Fair use", body: <p>Don&apos;t send false requests or spam, and don&apos;t try to open pages that aren&apos;t yours.</p> },
        { heading: "Changes", body: <p>We may update these terms by posting a new version here with a new date. Changes don&apos;t affect proposals you already approved.</p> },
      ]}
    />
  );
}
