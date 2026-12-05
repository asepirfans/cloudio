"use client";

import { audioManager } from "@/audio/AudioManager";
import { usePlayerStore } from "@/stores/player-store";
import type { Track } from "@/types/music";

export function getAudio(): HTMLAudioElement {
  return audioManager.getAudioElement();
}

export function getAudioElement(): HTMLAudioElement | null {
  return audioManager.getAudioElement();
}

export function initAudioEngine() {
  if (typeof window === "undefined") return;

  audioManager.setStoreSync({
    setState: (partial) => usePlayerStore.setState(partial),
    getState: () => usePlayerStore.getState(),
  });

  audioManager.restoreResumeState();
  if (typeof (usePlayerStore as any).persist?.onFinishHydration === "function") {
    (usePlayerStore as any).persist.onFinishHydration(() => {
      audioManager.restoreResumeState();
    });
  }
}

export function playTrackDirectly(
  track: Track,
  options?: {
    queue?: Track[];
    index?: number;
    useSmartQueue?: boolean;
  }
) {
  const store = usePlayerStore.getState();

  if (store.currentTrack?.id === track.id) {
    if (store.isPlaying) {
      audioManager.pause();
    } else {
      audioManager.resume();
    }
    return;
  }

  if (options?.queue && options.queue.length > 0) {
    const idx =
      options.index !== undefined && options.index >= 0
        ? options.index
        : options.queue.findIndex((t) => t.id === track.id);
    audioManager.setQueue(options.queue, idx !== -1 ? idx : 0);
  } else if (options?.useSmartQueue) {
    store.playSmartQueue(track);
  } else {
    audioManager.setQueue([track], 0);
  }
}

export function prefetchNextTrack() {
  audioManager.prepareNextTrack();
}

export function saveCurrentResumeState(force = false) {
  audioManager.saveResumeState(force);
}

export function restoreResumeState() {
  audioManager.restoreResumeState();
}
