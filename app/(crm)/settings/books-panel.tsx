import { formatDateTime } from "@/lib/format";
import type { booksStatus } from "@/lib/services/books-sync";
import { removeKathyKeyAction, saveKathyKeyAction, sendBooksNowAction } from "./books-actions";

type Row = { id: string; name: string; status: Awaited<ReturnType<typeof booksStatus>> };

/** Owner only: each company's link to Admin Kathy, where the books are kept. */
export function BooksPanel({ rows, notice }: { rows: Row[]; notice: string | null }) {
  return (
    <section className="card p-4" id="books">
      <h2 className="font-semibold">Books (Admin Kathy)</h2>
      <p className="mt-1 text-sm text-gray-600">
        Every sent invoice and every payment goes to Admin Kathy, past ones too. Changes go once a night, around 3 am. Payments land in Kathy&apos;s Undeposited
        Funds until you record the bank deposit there. Jobs go too: once connected, a company&apos;s job costs are entered in Kathy (bills, card and bank
        transactions, payroll hours put on the job) and read back onto each job here every night; the CRM&apos;s own Add cost is turned off. Make each
        company&apos;s key in Kathy under Company → Connected CRM.
      </p>
      {notice && <p className="mt-2 bg-blue-50 p-2 text-sm text-blue-800">{notice}</p>}
      <ul className="mt-3 divide-y text-sm">
        {rows.map(({ id, name, status: s }) => (
          <li key={id} className="py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium">{name}</span>
              {s.connected ? (
                <>
                  <span className="text-green-700">
                    Sending to {s.company} · {s.synced} in Kathy{s.lastSyncedAt ? ` · last ${formatDateTime(s.lastSyncedAt)}` : " · first send tonight"}
                  </span>
                  <form action={sendBooksNowAction}>
                    <input type="hidden" name="companyId" value={id} />
                    <button className="btn-secondary py-1 text-xs">Send now</button>
                  </form>
                  <form action={removeKathyKeyAction}>
                    <input type="hidden" name="companyId" value={id} />
                    <button className="text-red-700 underline">Disconnect</button>
                  </form>
                </>
              ) : (
                <form action={saveKathyKeyAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="companyId" value={id} />
                  <input name="key" className="input w-72" placeholder="kathy_…" aria-label={`Admin Kathy key for ${name}`} autoComplete="off" required />
                  <button className="btn-primary">Connect</button>
                </form>
              )}
            </div>
            {s.problems.length > 0 && (
              <div className="mt-2">
                <p className="text-amber-800">Kathy couldn&apos;t take {s.problems.length}. Each is tried again the next night.</p>
                <ul className="mt-1 space-y-1 text-xs text-gray-600">
                  {s.problems.map((p) => (
                    <li key={p.ref}>{p.error}</li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
