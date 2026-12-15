// Customers from a spreadsheet saved as CSV. Reading is separate from saving, so the owner sees what will happen first.
// People already on file (same phone or email) are left alone. Nothing is texted or emailed.

import { randomUUID } from "node:crypto";
import { parseCsv } from "@/lib/csv";
import { db, type Tx } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { ForbiddenError, ValidationError, actorUserId, isOwner, type Actor } from "./actor";

const MAX_ROWS = 5_000;

/** Column names other programs use, lowercase with only letters and digits. The first match wins. */
const COLUMNS = {
  name: ["name", "fullname", "customername", "displayname", "customer", "client", "clientname"],
  first: ["firstname", "first"],
  last: ["lastname", "last"],
  company: ["company", "companyname", "business", "businessname"],
  phone: ["mobilenumber", "mobilephone", "mobile", "cellphone", "cell", "phone", "phonenumber", "primaryphone", "mainphone", "homenumber", "homephone", "worknumber", "workphone"],
  email: ["email", "emailaddress", "primaryemail", "mainemail"],
  street: ["street", "address", "streetaddress", "addressstreet", "street1", "address1", "addressline1", "addressstreetline1", "serviceaddress", "billingstreet"],
  unit: ["unit", "apt", "suite", "street2", "address2", "addressline2", "addressstreetline2"],
  city: ["city", "addresscity", "billingcity"],
  state: ["state", "addressstate", "billingstate"],
  zip: ["zip", "zipcode", "postalcode", "addresszip", "addresspostalcode", "billingzip"],
  notes: ["notes", "note", "customernotes"],
  tags: ["tags", "customertags", "labels"],
  source: ["leadsource", "source", "referralsource", "howdidyouhearaboutus"],
  since: ["createddate", "datecreated", "createdat", "customersince", "created"],
} as const;
type Column = keyof typeof COLUMNS;

type Address = { street: string; unit: string | null; city: string; state: string; zip: string | null };
type NewCustomer = { name: string; phone: string | null; email: string | null; type: "residential" | "commercial"; notes: string | null; tags: string[]; addresses: Address[]; createdAt?: Date; leadSource: string };

/** "11/18/2026" or "2026-11-18" (as DripJobs, Housecall Pro and spreadsheets write them), only if in the past. */
function pastDate(v: string): Date | undefined {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  const [y, m, d] = us ? [+us[3]!, +us[1]!, +us[2]!] : iso ? [+iso[1]!, +iso[2]!, +iso[3]!] : [];
  if (!y || !m || !d) return undefined;
  const date = new Date(Date.UTC(y, m - 1, d, 17)); // noon Eastern, so the day never shifts
  return date.getUTCMonth() === m - 1 && date <= new Date() && y >= 1990 ? date : undefined;
}
export type ImportSummary = { add: number; addresses: number; existing: string[]; problems: string[]; sample: { name: string; phone: string | null; email: string | null; address: string }[] };

async function plan(tx: Tx, text: string) {
  const [head, ...rows] = parseCsv(text);
  if (!head || !rows.length) throw new ValidationError("That file has no customers in it");
  if (rows.length > MAX_ROWS) throw new ValidationError(`That file has ${rows.length.toLocaleString("en-US")} rows. Split it into files of ${MAX_ROWS.toLocaleString("en-US")} or fewer.`);
  const names = head.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  // Every matching column in order of preference, so a blank mobile number falls back to the home number.
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, options]) => [k, (options as readonly string[]).map((o) => names.indexOf(o)).filter((i) => i >= 0)])) as Record<Column, number[]>;
  if (!at.name.length && !at.first.length && !at.last.length && !at.company.length) throw new ValidationError("Couldn't find a name column. The first row should have column names like Name, Phone, Email, Street, City, State, Zip.");

  const onFile = await tx.customer.findMany({ select: { name: true, phone: true, email: true, properties: { select: { street: true } } } });
  const key = (name: string, street: string) => `${name.toLowerCase()}|${street.toLowerCase()}`;
  const taken = new Set(onFile.flatMap((c) => [c.phone, c.email?.toLowerCase(), ...c.properties.map((p) => key(c.name, p.street)), ...(c.phone || c.email || c.properties.length ? [] : [key(c.name, "")])]).filter((v): v is string => Boolean(v)));

  const add: NewCustomer[] = [];
  const seen = new Map<string, NewCustomer>();
  const existing: string[] = [];
  const problems: string[] = [];
  rows.forEach((r, n) => {
    const get = (c: Column, max: number) => (at[c].map((i) => r[i] ?? "").find(Boolean) ?? "").slice(0, max);
    const line = `Row ${n + 2}`;
    const person = [get("first", 100), get("last", 100)].filter(Boolean).join(" ");
    const company = get("company", 200);
    const name = get("name", 200) || person || company;
    if (!name) return void problems.push(`${line}: no name, skipped`);

    const rawPhone = get("phone", 60);
    const rawEmail = get("email", 200);
    const phone = at.phone.map((i) => normalizePhone(r[i])).find(Boolean) ?? null;
    const email = normalizeEmail(rawEmail);
    // Kept in the notes, so nothing typed in the old system is lost.
    const source = get("source", 200);
    const kept = [get("notes", 9_000), source ? `Lead source: ${source}` : "", company && company !== name ? `Company: ${company}` : "", rawPhone && !phone ? `Phone in the imported file: ${rawPhone}` : "", rawEmail && !email ? `Email in the imported file: ${rawEmail}` : ""].filter(Boolean);
    const street = get("street", 200);
    const address: Address | null = street ? { street, unit: get("unit", 50) || null, city: get("city", 100) || "Cincinnati", state: (/^[a-z]{2}$/i.test(get("state", 40)) ? get("state", 2) : "OH").toUpperCase(), zip: get("zip", 10) || null } : null;

    const keys = [phone, email].filter((v): v is string => Boolean(v));
    if (!keys.length) keys.push(key(name, street));
    if (keys.some((k) => taken.has(k))) return void existing.push(name);
    const same = keys.map((k) => seen.get(k)).find(Boolean);
    if (same) {
      // The same person again: usually a second address.
      for (const k of keys) seen.set(k, same);
      if (address && !same.addresses.some((a) => a.street.toLowerCase() === address.street.toLowerCase() && a.unit === address.unit)) same.addresses.push(address);
      else problems.push(`${line}: ${name} is in the file more than once, added once`);
      return;
    }
    if (rawPhone && !phone) problems.push(`${line}: ${name}'s phone isn't a US number, kept in their notes`);
    if (rawEmail && !email) problems.push(`${line}: ${name}'s email doesn't look right, kept in their notes`);
    const tags = [...new Set(get("tags", 500).split(/[,;|]/).map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
    const customer: NewCustomer = { name, phone, email, type: company && !person ? "commercial" : "residential", notes: kept.join("\n") || null, tags, addresses: address ? [address] : [], createdAt: pastDate(get("since", 40)), leadSource: source };
    for (const k of keys) seen.set(k, customer);
    add.push(customer);
  });
  return { add, existing, problems };
}

function ownerOnly(actor: Actor) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can import customers");
}

const summary = (p: Awaited<ReturnType<typeof plan>>): ImportSummary => ({
  add: p.add.length,
  addresses: p.add.reduce((s, c) => s + c.addresses.length, 0),
  existing: p.existing,
  problems: p.problems,
  sample: p.add.slice(0, 5).map((c) => ({ name: c.name, phone: c.phone, email: c.email, address: c.addresses.map((a) => [a.street, a.unit, a.city, a.state, a.zip].filter(Boolean).join(", ")).join("; ") })),
});

/** What importing this file would do. Saves nothing. */
export async function previewCustomerImport(actor: Actor, text: string) {
  ownerOnly(actor);
  return summary(await plan(db as unknown as Tx, text));
}

export async function importCustomers(actor: Actor, text: string) {
  ownerOnly(actor);
  return db.$transaction(
    async (tx) => {
      // One import at a time, so a double click can't add everyone twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('customer-import'))`;
      const p = await plan(tx, text);
      const rows = p.add.map((c) => ({ ...c, id: randomUUID() }));
      await tx.customer.createMany({ data: rows.map(({ id, name, phone, email, type, notes, tags, createdAt, leadSource }) => ({ id, name, phone, email, type, notes, tags, leadSource, ...(createdAt ? { createdAt } : {}) })) });
      await tx.property.createMany({ data: rows.flatMap((c) => c.addresses.map((a) => ({ ...a, customerId: c.id }))) });
      await tx.activity.createMany({ data: rows.map((c) => ({ type: "customer_created", customerId: c.id, body: "Imported from a spreadsheet", userId: actorUserId(actor) })) });
      return summary(p);
    },
    { timeout: 60_000 },
  );
}
