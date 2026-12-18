"use client";

import { useState, useTransition } from "react";
import { RecordPicker, type Choice } from "../record-picker";
import { refilePhotoAction, setPhotoNoteAction } from "../actions";

type Category = "estimate" | "project" | "uncategorized";

/** Move a photo to another estimate / project, or back to Uncategorized. */
export function RefilePhoto({ id, category: start, value: startValue, estimates, projects }: { id: string; category: Category; value: string; estimates: Choice[]; projects: Choice[] }) {
  const [category, setCategory] = useState<Category>(start);
  const [value, setValue] = useState(startValue);
  const [msg, setMsg] = useState("");
  const [pending, run] = useTransition();
  const choices = category === "estimate" ? estimates : projects;
  const ready = category === "uncategorized" || choices.some((c) => c.value === value);
  const same = category === start && value === startValue;
  return (
    <section className="space-y-3 border border-gray-300 p-3" aria-label="File this photo">
      <h2 className="font-medium">File under</h2>
      <div className="grid grid-cols-3 border border-gray-900" role="radiogroup" aria-label="Category">
        {(["estimate", "project", "uncategorized"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={category === c}
            className={`px-2 py-2 text-sm ${category === c ? "rounded-md bg-brand text-white" : "bg-white"}`}
            onClick={() => {
              setCategory(c);
              setValue(c === start ? startValue : "");
              setMsg("");
            }}
          >
            {c === "estimate" ? "Estimate" : c === "project" ? "Project" : "Uncategorized"}
          </button>
        ))}
      </div>
      {category !== "uncategorized" && (
        <RecordPicker label={category === "estimate" ? "Estimate" : "Project"} choices={choices} value={value} onChange={setValue} empty={category === "estimate" ? "No open estimates." : "No jobs."} />
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={!ready || same || pending}
          onClick={() =>
            run(async () => {
              const r = await refilePhotoAction(id, category, category === "uncategorized" ? "" : value);
              setMsg(r?.error ?? "Moved");
            })
          }
        >
          Move photo
        </button>
        {msg && (
          <span role={msg === "Moved" ? "status" : "alert"} className={`text-sm ${msg === "Moved" ? "text-green-700" : "text-red-700"}`}>
            {msg}
          </span>
        )}
      </div>
    </section>
  );
}

export function PhotoNote({ id, note }: { id: string; note: string }) {
  const [text, setText] = useState(note);
  const [msg, setMsg] = useState("");
  const [pending, run] = useTransition();
  return (
    <section className="space-y-2" aria-label="Note">
      <label className="block">
        <span className="label">Note</span>
        <textarea className="input" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="What this shows (e.g. water damage under sink)" />
      </label>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="btn-secondary"
          disabled={pending || text === note}
          onClick={() =>
            run(async () => {
              const r = await setPhotoNoteAction(id, text);
              setMsg(r?.error ?? "Saved");
            })
          }
        >
          Save note
        </button>
        {msg && <span className={`text-sm ${msg === "Saved" ? "text-green-700" : "text-red-700"}`}>{msg}</span>}
      </div>
    </section>
  );
}
