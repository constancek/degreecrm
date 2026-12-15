import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { StatementPaper } from "@/components/invoices/statement-paper";
import { statementByToken } from "@/lib/services/statements";

export const metadata: Metadata = { title: { absolute: "Statement | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

/** A customer's statement, by private link: their invoices with what's still owed, each linking to the invoice. */
export default async function CustomerStatementPage({ params }: PageProps<"/s/[token]">) {
  const { token } = await params;
  const st = await statementByToken(token);
  if (!st) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that statement</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office to send it again.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 p-4 sm:py-10">
      <StatementPaper st={st} customer />
      <p className="text-center text-sm">
        <a href={`/s/${token}/pdf`} className="underline">
          Download PDF
        </a>
      </p>
    </main>
  );
}
