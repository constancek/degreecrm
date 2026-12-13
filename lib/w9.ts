/**
 * Substitute Form W-9 (Rev. March 2024 wording). The IRS accepts a substitute W-9
 * if it has the same certification language; e-signatures are fine for 1099-NEC payees.
 */
export const W9_CERTIFICATION = [
  "Under penalties of perjury, I certify that:",
  "1. The number shown on this form is my correct taxpayer identification number (or I am waiting for a number to be issued to me); and",
  "2. I am not subject to backup withholding because (a) I am exempt from backup withholding, or (b) I have not been notified by the Internal Revenue Service (IRS) that I am subject to backup withholding as a result of a failure to report all interest or dividends, or (c) the IRS has notified me that I am no longer subject to backup withholding; and",
  "3. I am a U.S. citizen or other U.S. person; and",
  "4. The FATCA code(s) entered on this form (if any) indicating that I am exempt from FATCA reporting is correct.",
];

export const W9_CONSENT_NOTE =
  "The Internal Revenue Service does not require your consent to any provision of this document other than the certifications required to avoid backup withholding.";

export const TAX_CLASSES = [
  { value: "individual", label: "Individual / sole proprietor", hint: "Most people pick this" },
  { value: "llc", label: "LLC", hint: "You have a registered LLC" },
  { value: "s_corp", label: "S corporation", hint: "" },
  { value: "c_corp", label: "C corporation", hint: "" },
  { value: "partnership", label: "Partnership", hint: "" },
  { value: "trust", label: "Trust / estate", hint: "" },
  { value: "other", label: "Other", hint: "" },
] as const;

/** Rejects obvious junk. Not a real IRS TIN match. */
export function validateTin(type: "ssn" | "ein", raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (d.length !== 9) return `${type === "ssn" ? "SSN" : "EIN"} must be 9 digits.`;
  if (/^(\d)\1{8}$/.test(d) || d === "123456789") return "That number doesn't look real.";
  if (type === "ssn") {
    const area = d.slice(0, 3), group = d.slice(3, 5), serial = d.slice(5);
    if (area === "000" || area === "666" || group === "00" || serial === "0000") return "That SSN isn't valid.";
    // 9xx = ITIN, which is allowed on a W-9 in the SSN box.
  } else if (d.startsWith("00")) {
    return "That EIN isn't valid.";
  }
  return null;
}

export const US_STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
