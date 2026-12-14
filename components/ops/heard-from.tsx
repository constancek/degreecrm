/** Degree's "Heard about us" picker: the lead sources from Settings, plus the lead's current value if it was turned off. */
export function HeardFromSelect({ options, value = "", id = "heardFrom" }: { options: string[]; value?: string; id?: string }) {
  const all = value && !options.includes(value) ? [...options, value] : options;
  if (!all.length) return null;
  return (
    <div>
      <label className="label" htmlFor={id}>
        Heard about us
      </label>
      <select id={id} name="heardFrom" className="input" defaultValue={value}>
        <option value="">Not asked</option>
        {all.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}
