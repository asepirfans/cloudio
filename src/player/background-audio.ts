"use client";

let wakeLockSentinel: any = null;

export async function requestScreenWakeLock() {
  if (typeof window === "undefined") return;
  if ("wakeLock" in navigator) {
    try {
      wakeLockSentinel = await (navigator as any).wakeLock.request("screen");
    } catch {
    }
  }
}

export function releaseScreenWakeLock() {
  if (wakeLockSentinel) {
    try {
      wakeLockSentinel.release();
      wakeLockSentinel = null;
    } catch {
    }
  }
}
