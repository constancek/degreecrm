// Where a customer came from, as imports write it into their notes ("Lead source: Website").
export function leadSourceOf(notes: string | null | undefined): string {
  return notes?.match(/^Lead source: (.+)$/m)?.[1].trim() ?? "";
}
