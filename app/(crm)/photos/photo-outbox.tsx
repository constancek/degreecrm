"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { QUEUE_EVENT, UPLOADED_EVENT, flushQueue, queued } from "@/lib/client/photo-queue";

/**
 * Runs on every signed-in page: keeps uploading photos waiting on this phone and shows how many are left. Photos
 * still waiting when the app is closed go up the next time it's opened.
 */
export function PhotoOutbox() {
  const [waiting, setWaiting] = useState(0);
  const [failed, setFailed] = useState(0);
  const [online, setOnline] = useState(true);
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    let alive = true;
    const count = async () => {
      const all = await queued().catch(() => []);
      if (!alive) return;
      setWaiting(all.filter((p) => !p.error).length);
      setFailed(all.filter((p) => p.error).length);
    };
    const kick = () => {
      setOnline(navigator.onLine);
      void flushQueue().finally(count);
    };
    void count();
    kick();
    const timer = window.setInterval(kick, 20_000);
    window.addEventListener("online", kick);
    window.addEventListener("offline", kick);
    window.addEventListener(QUEUE_EVENT, count);
    const onVisible = () => document.visibilityState === "visible" && kick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("online", kick);
      window.removeEventListener("offline", kick);
      window.removeEventListener(QUEUE_EVENT, count);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Gallery pages show new photos as they land.
  useEffect(() => {
    if (path === "/photos/take") return;
    let t: number | undefined;
    const onUploaded = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => router.refresh(), 800);
    };
    window.addEventListener(UPLOADED_EVENT, onUploaded);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(UPLOADED_EVENT, onUploaded);
    };
  }, [path, router]);

  if (!waiting && !failed) return null;
  const s = (n: number) => (n === 1 ? "" : "s");
  return (
    <Link
      href="/photos/take"
      role="status"
      className="fixed right-3 bottom-3 z-40 border border-gray-900 bg-white px-3 py-2 text-sm shadow-md print:hidden"
    >
      {waiting > 0 && (online ? `Uploading ${waiting} photo${s(waiting)}…` : `${waiting} photo${s(waiting)} waiting for signal`)}
      {waiting > 0 && failed > 0 && " · "}
      {failed > 0 && <span className="text-red-700">{failed} photo{s(failed)} need{failed === 1 ? "s" : ""} attention</span>}
    </Link>
  );
}
