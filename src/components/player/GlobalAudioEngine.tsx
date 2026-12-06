"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { initAudioEngine } from "@/player/audio-engine";
import { usePlayerStore } from "@/stores/player-store";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

export function GlobalAudioEngine() {
  const router = useRouter();

  useEffect(() => {
    initAudioEngine();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      const state = usePlayerStore.getState();

      if (e.key === "/") {
        e.preventDefault();
        const existingSearch = document.querySelector<HTMLInputElement>(
          'input[aria-label="Cari musik atau tempel link TikTok"]'
        );
        if (existingSearch) {
          existingSearch.focus();
          existingSearch.select();
        } else {
          router.push("/search");
        }
        return;
      }

      if (!state.currentTrack) return;

      if (e.code === "Space") {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === "BUTTON" || target.tagName === "A")) {
          return;
        }
        e.preventDefault();
        state.togglePlay();
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        const dur = state.duration || 0;
        const nextTime = Math.min(dur > 0 ? dur : state.currentTime + 5, state.currentTime + 5);
        state.seek(nextTime);
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        state.seek(Math.max(0, state.currentTime - 5));
        return;
      }

      if (e.shiftKey && (e.key === "N" || e.key === "n")) {
        e.preventDefault();
        state.next();
        return;
      }

      if (e.shiftKey && (e.key === "P" || e.key === "p")) {
        e.preventDefault();
        state.previous();
        return;
      }

      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        state.toggleMute();
        return;
      }

      if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        if (state.showFullPlayer && state.showLyrics) {
          state.setShowFullPlayer(false);
          state.setShowLyrics(false);
        } else {
          state.setShowQueue(false);
          state.setShowLyrics(true);
          state.setShowFullPlayer(true);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [router]);

  return null;
}
