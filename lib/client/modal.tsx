"use client";

import { useDialog } from "./use-dialog";

/** Centered dialog: Escape closes, focus stays inside. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`mx-auto my-6 w-full rounded-lg bg-white p-4 shadow-xl ${wide ? "max-w-2xl" : "max-w-lg"}`}>
        <h2 className="text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}
