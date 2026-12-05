"use client";

import { useEffect } from "react";

const UPDATE_INTERVAL_MS = 10 * 60 * 1000;

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let registration: ServiceWorkerRegistration | null = null;
    let lastCheckedAt = Date.now();

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        void reg.update().catch(() => {});
      })
      .catch(() => {});

    const checkUpdateOnResume = () => {
      if (document.visibilityState !== "visible" || !registration) return;
      const now = Date.now();
      if (now - lastCheckedAt < UPDATE_INTERVAL_MS) return;
      lastCheckedAt = now;
      void registration.update().catch(() => {});
    };

    document.addEventListener("visibilitychange", checkUpdateOnResume);
    return () => {
      document.removeEventListener("visibilitychange", checkUpdateOnResume);
    };
  }, []);

  return null;
}
