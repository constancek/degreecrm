import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { SettingsNav } from "./settings-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const user = await requireUser();
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
        <Suspense fallback={<div className="md:w-56" />}>
          <SettingsNav isOwner={user.role === "owner"} />
        </Suspense>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
