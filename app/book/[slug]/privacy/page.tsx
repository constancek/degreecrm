import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { Policy, formCompany } from "../policy";

export const metadata: Metadata = { title: { absolute: "Privacy Policy | Bulldog Remodel Group" }, icons: iconsFor("remodel") };

/** Privacy policy for people who use a Bulldog booking form and Bulldog's customer pages. */
export default async function BookingPrivacyPage({ params }: PageProps<"/book/[slug]/privacy">) {
  const c = await formCompany((await params).slug);
  return (
    <Policy
      company={c}
      title="Privacy Policy"
      sections={[
        { heading: "What this covers", body: <p>This policy explains what {c.name} does with the information you give us through our appointment request form, our proposal, invoice and customer pages, and our texts and emails.</p> },
        {
          heading: "What we collect",
          body: (
            <ul>
              <li>Your name, phone number, email address and project address.</li>
              <li>What you tell us about your project, the dates that suit you, and photos you add.</li>
              <li>Proposals, change orders, invoices, payments and your electronic signature, if you hire us.</li>
              <li>Messages between you and us, and whether an email was opened.</li>
              <li>The internet address (IP) a form or signature was sent from, to stop spam and show a signature is genuine.</li>
            </ul>
          ),
        },
        {
          heading: "How we use it",
          body: (
            <ul>
              <li>To contact you about your request, schedule visits, and prepare proposals.</li>
              <li>To do the work, bill it and keep records.</li>
              <li>To send appointment reminders, follow-ups and news, which you can turn off at any time.</li>
            </ul>
          ),
        },
        {
          heading: "Who sees it",
          body: (
            <>
              <p>Our staff, and the crews and suppliers who need details such as the address to do your project. We also use service providers for hosting, email, texting, calendars and online payments; they handle the information only to provide that service to us. Card and bank details go straight to the payment processor and are never stored by us.</p>
              <p className="mt-3">We don&apos;t sell your information. We don&apos;t share your mobile number or your consent to texts with anyone for their marketing.</p>
            </>
          ),
        },
        { heading: "Text messages", body: <p>We text you only if you agreed or texted us first. Message and data rates may apply, and message frequency varies. Reply STOP to opt out or HELP for help. You don&apos;t have to agree to texts to hire us.</p> },
        { heading: "Your choices", body: <p>Ask us to show, correct or delete your information, and we will, except for records we have to keep, such as signed contracts and invoices. Every marketing email has a link to stop them.</p> },
      ]}
    />
  );
}
