import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOffice } from "@/lib/session";
import { ImportCustomers } from "./import-customers";

export const metadata: Metadata = { title: "Import customers" };

export default async function ImportPage() {
  if ((await requireOffice()).role !== "owner") redirect("/customers");
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4">
      <div>
        <Link href="/customers" className="text-sm text-brand hover:underline">
          ← Customers
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Import customers</h1>
        <p className="mt-1 text-sm text-gray-600">
          Export your customers from the other program, or save your spreadsheet as CSV. The first row needs column names such as Name, Phone, Email, Street, City, State, Zip, Notes and Tags. You see what will be added before anything is saved, and nobody is texted or emailed.
        </p>
      </div>
      <ImportCustomers />
    </div>
  );
}
