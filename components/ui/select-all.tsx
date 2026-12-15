"use client";

/** A header checkbox that ticks every `name` checkbox in its form (bulk actions on a table). */
export function SelectAll({ name = "id", label = "Select all on this page" }: { name?: string; label?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      onChange={(e) => {
        const form = e.currentTarget.form;
        if (!form) return;
        for (const box of form.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`)) box.checked = e.currentTarget.checked;
      }}
    />
  );
}
