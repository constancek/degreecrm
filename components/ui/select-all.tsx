"use client";

/** A header checkbox that ticks every `name` checkbox in its form (bulk actions on a table). */
export function SelectAll({ name = "id", label = "Select all on this page", form }: { name?: string; label?: string; /** id of the form the boxes belong to, when they sit outside it */ form?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      form={form}
      onChange={(e) => {
        const owner = e.currentTarget.form;
        if (!owner) return;
        for (const box of owner.elements) if (box instanceof HTMLInputElement && box.type === "checkbox" && box.name === name) box.checked = e.currentTarget.checked;
      }}
    />
  );
}
