"use client";

import { useTransition } from "react";
import { switchCompanyAction } from "./company-actions";

export function CompanySwitcher({ companies, currentId }: { companies: { id: string; name: string; shortName: string; color: string }[]; currentId: string }) {
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Company" className="flex rounded-lg bg-gray-100 p-0.5 text-sm">
      {companies.map((c) => (
        <button
          key={c.id}
          type="button"
          disabled={pending}
          aria-pressed={c.id === currentId}
          title={c.name}
          onClick={() => c.id !== currentId && start(() => switchCompanyAction(c.id))}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap transition pointer-coarse:py-2.5 ${c.id === currentId ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
        >
          <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: c.color }} />
          {c.shortName}
        </button>
      ))}
    </div>
  );
}
