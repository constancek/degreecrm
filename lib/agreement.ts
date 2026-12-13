/**
 * Starting text for each company's Independent Contractor Agreement.
 * The office edits the real text in Settings (each save is a new version;
 * every signed copy keeps a snapshot of the exact text that was signed).
 *
 * Fields: {{company}} {{contractor}} {{business}} {{date}}
 *
 * NOTE: starter language only. Have an Ohio attorney review before relying on it.
 */
export const DEFAULT_AGREEMENT = `INDEPENDENT CONTRACTOR AGREEMENT

This Agreement is made on {{date}} between {{company}} ("Company") and {{contractor}} {{business}} ("Contractor").

1. SERVICES. Contractor will perform construction, remodeling, mechanical, or labor services on projects the Company offers and Contractor accepts. Each project, day of work, or job is accepted separately. Contractor may turn down any project.

2. INDEPENDENT CONTRACTOR. Contractor is an independent contractor, not an employee. Contractor controls the manner and means of doing the work, provides their own tools unless agreed otherwise, and is free to work for others. Contractor is not eligible for employee benefits, and Company will not withhold income tax, Social Security, or Medicare from payments.

3. PAYMENT. Company will pay the rate agreed for each project (day rate, hourly rate, or fixed job price). Contractor will report days/hours or submit an invoice as Company requests. Payments will be reported to the IRS on Form 1099-NEC when the law requires it. Contractor is responsible for all of their own taxes.

4. TAX INFORMATION. Contractor will provide a completed Form W-9 before receiving any payment, and will update it if anything changes.

5. QUALITY AND WARRANTY. Contractor will perform all work in a good and workmanlike manner, to code, and to the project specifications. Contractor will correct defective work at no additional cost.

6. SAFETY AND SITE RULES. Contractor will follow all OSHA and job-site safety rules, use proper protective equipment, keep the work area clean, and treat customers, their homes, and their property with respect. No alcohol, drugs, or smoking on any job site. Contractor will report any injury or property damage to Company immediately.

7. INSURANCE. If Contractor carries general liability or workers' compensation insurance, Contractor will provide current certificates and notify Company if coverage lapses. If Contractor has no workers' compensation coverage, Contractor accepts responsibility for their own injuries to the extent permitted by Ohio law.

8. CUSTOMERS. Contractor will not solicit or accept work directly from Company's customers that Contractor met through Company, during this Agreement and for 12 months after.

9. CONFIDENTIALITY. Contractor will keep customer information, pricing, and Company business information confidential.

10. INDEMNITY. Contractor will indemnify and hold Company harmless from claims, damages, or costs caused by Contractor's negligence or failure to follow this Agreement.

11. TERM. Either party may end this Agreement at any time with notice. Sections 3, 8, 9, and 10 survive.

12. ENTIRE AGREEMENT. This is the whole agreement between the parties, governed by the laws of the State of Ohio. Electronic signatures are binding.`;

export const SAFETY_ACK =
  "I have read and will follow the job-site safety and conduct rules in Section 6, including wearing proper protective equipment and reporting any injury or damage immediately.";

export function fillAgreement(
  text: string,
  f: { company: string; contractor: string; business?: string; date: string },
) {
  return text
    .replaceAll("{{company}}", f.company)
    .replaceAll("{{contractor}}", f.contractor)
    .replaceAll("{{business}}", f.business ? `(doing business as ${f.business})` : "")
    .replaceAll("{{date}}", f.date)
    .replace(/ {2,}/g, " ");
}
