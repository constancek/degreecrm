"use client";

import { useEffect, useState } from "react";
import { IconClose, IconMenu } from "./icons";

/** Phones and tablets: the portal menu slides in from the left. */
export function PortalDrawer({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);
  return (
    <div className="lg:hidden">
      <button type="button" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)} className="-ml-1 flex size-10 items-center justify-center rounded-md text-gray-700 hover:bg-gray-100">
        <IconMenu />
      </button>
      {open && (
        <div className="fixed inset-0 z-50">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label={`${label} menu`} className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto bg-white px-5 py-5 shadow-xl">
            <div className="mb-2 flex justify-end">
              <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="flex size-10 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100">
                <IconClose />
              </button>
            </div>
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
