"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { markTextsReadAction } from "../ops-actions";

/** Checks for new texts every 20 seconds while the tab is open in front. */
export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 20_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

/** Marks the conversation read once it's really on screen (not when a link to it is preloaded). */
export function MarkRead({ customerId, upTo }: { customerId: string; upTo: string }) {
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === "visible") void markTextsReadAction(customerId, upTo);
    };
    mark();
    document.addEventListener("visibilitychange", mark, { once: true });
    return () => document.removeEventListener("visibilitychange", mark);
  }, [customerId, upTo]);
  return null;
}
