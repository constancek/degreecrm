import type { Metadata } from "next";
import { photoChoice, photoCompanies, photoTargets, type PhotoCategory } from "@/lib/services/photos";
import { photoCompany } from "../company";
import { TakePhotos } from "./take-photos";

export const metadata: Metadata = { title: "Take photos" };

/** ?lead= / ?deal= / ?job= start on that record (the "Take photos" buttons on record pages). */
export default async function TakePhotosPage({ searchParams }: PageProps<"/photos/take">) {
  const scope = await photoCompany();
  const { user } = scope;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const preset = one("job") ? `job:${one("job")}` : one("deal") ? `deal:${one("deal")}` : one("lead") ? `lead:${one("lead")}` : "";
  const found = preset ? await photoChoice(user, preset) : null;
  // Opened from a record: that record's company, even if the menu has the other one picked.
  const company = (found && (await photoCompanies(user)).find((c) => c.id === found.companyId)) || scope.company;
  const targets = await photoTargets(user, company.id);
  let initial: { category: PhotoCategory; value: string } = { category: "uncategorized", value: "" };
  if (found) {
    const list = found.category === "project" ? targets.projects : targets.estimates;
    if (!list.some((c) => c.value === preset)) list.unshift(found.choice);
    initial = { category: found.category, value: preset };
  } else if (one("category") === "estimate" || one("category") === "project") {
    initial = { category: one("category") as PhotoCategory, value: "" };
  }
  return <TakePhotos companyId={company.id} companyName={company.name} estimates={targets.estimates} projects={targets.projects} initial={initial} />;
}
