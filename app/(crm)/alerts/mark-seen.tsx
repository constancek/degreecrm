"use client";

import { useEffect } from "react";
import { markAlertsSeenAction } from "./actions";

/** Opening the list counts as seeing it: the bell clears once the page has been shown. */
export function MarkSeen({ upTo }: { upTo: string }) {
  useEffect(() => {
    void markAlertsSeenAction(upTo);
  }, [upTo]);
  return null;
}
