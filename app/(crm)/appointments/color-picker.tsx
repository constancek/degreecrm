"use client";

import { useState } from "react";
import { EVENT_COLORS, eventColorName } from "@/lib/appointment-types";

/** "Event Color": the 22 colours as swatches (radio buttons named after the colour). */
export function ColorPicker({ value }: { value: string }) {
  const [color, setColor] = useState(value);
  return (
    <div>
      <span className="label">
        Event Color: <span className="font-normal">{eventColorName(color)}</span>
      </span>
      <div role="radiogroup" aria-label="Event color" className="flex flex-wrap gap-1.5">
        {EVENT_COLORS.map(([key, name, hex]) => (
          <label key={key} title={name} className="cursor-pointer">
            <input type="radio" name="color" value={key} checked={color === key} onChange={() => setColor(key)} aria-label={name} className="peer sr-only" />
            <span
              className="block size-6 ring-offset-2 peer-checked:ring-2 peer-checked:ring-gray-900 peer-focus-visible:outline-2 peer-focus-visible:outline-gray-900"
              style={{ backgroundColor: hex }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
