import type { Metadata } from "next";

// Browser tab icons (public/icons): Degree = °C on ink, Bulldog = B on Bulldog red, so the two companies' tabs differ.
export function iconsFor(kind: "service" | "remodel"): Metadata["icons"] {
  const n = kind === "remodel" ? "bulldog" : "degree";
  return {
    icon: [
      { url: `/icons/${n}.svg`, type: "image/svg+xml" },
      { url: `/icons/${n}-32.png`, sizes: "32x32", type: "image/png" },
    ],
    apple: `/icons/${n}-180.png`,
  };
}
