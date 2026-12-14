import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { runsService } from "@/lib/services/actor";
import { requireUser } from "@/lib/session";
import { listFieldStaff } from "@/lib/services/users";
import { listLeadSources } from "@/lib/services/lead-sources";
import { NewLeadForm } from "./new-lead-form";

export const metadata: Metadata = { title: "New lead" };

export default async function NewLeadPage() {
  const user = await requireUser();
  if (user.role === "office" && !runsService(user)) redirect("/jobs");
  const staff = runsService(user) ? await listFieldStaff() : [];
  const sources = await listLeadSources(user, "degree").catch(() => []);
  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">New lead</h1>
      <NewLeadForm
        staff={staff.map((s) => ({ id: s.id, name: s.name }))}
        canAssign={runsService(user)}
        heardFrom={sources.map((s) => s.name)}
        mapsKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || undefined}
      />
    </div>
  );
}
