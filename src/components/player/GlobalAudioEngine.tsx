"use client";

import { useEffect } from "react";
import { initAudioEngine } from "@/player/audio-engine";

export function GlobalAudioEngine() {
  useEffect(() => {
    initAudioEngine();
  }, []);

  return null;
}
