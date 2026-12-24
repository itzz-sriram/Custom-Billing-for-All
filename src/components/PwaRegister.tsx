"use client";

import { useEffect } from "react";

/** Registers the versioned shell service worker. It never caches API responses or signed-in pages. */
export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const id = window.setTimeout(() => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* installability is best-effort; billing works without it */
      });
    }, 800);
    return () => window.clearTimeout(id);
  }, []);
  return null;
}
