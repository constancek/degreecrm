import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { requireUser } from "@/lib/session";

/** Each role and company has its own home screen. */
export default async function Home() {
  const user = await requireUser();
  if (user.role === "tech") redirect("/my-day");
  const { current } = await companyScope();
  redirect(current.kind === "remodel" ? "/jobs" : "/pipeline");
}
