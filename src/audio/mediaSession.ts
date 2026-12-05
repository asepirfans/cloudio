import type { Track } from "@/types/music";
import { audioLogger } from "./logger";

export interface MediaSessionActionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeekTo: (time: number, fastSeek?: boolean) => void;
  onSeekForward: (offset: number) => void;
  onSeekBackward: (offset: number) => void;
  onStop?: () => void;
}

export function setupMediaSession(handlers: MediaSessionActionHandlers) {
  if (typeof window === "undefined" || !("mediaSession" in navigator)) return;

  try {
    navigator.mediaSession.setActionHandler("play", () => {
      audioLogger.log("MediaSession action: play");
      handlers.onPlay();
    });

    navigator.mediaSession.setActionHandler("pause", () => {
      audioLogger.log("MediaSession action: pause");
      handlers.onPause();
    });

    navigator.mediaSession.setActionHandler("nexttrack", () => {
      audioLogger.log("MediaSession action: nexttrack");
      handlers.onNext();
    });

    navigator.mediaSession.setActionHandler("previoustrack", () => {
      audioLogger.log("MediaSession action: previoustrack");
      handlers.onPrevious();
    });

    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime !== undefined && Number.isFinite(details.seekTime)) {
        handlers.onSeekTo(details.seekTime, Boolean(details.fastSeek));
      }
    });

    try {
      navigator.mediaSession.setActionHandler("seekforward", () => {
        audioLogger.log("MediaSession action: seekforward-as-nexttrack");
        handlers.onNext();
      });
      navigator.mediaSession.setActionHandler("seekbackward", () => {
        audioLogger.log("MediaSession action: seekbackward-as-previoustrack");
        handlers.onPrevious();
      });
    } catch {
    }

    try {
      navigator.mediaSession.setActionHandler("stop", () => {
        handlers.onStop ? handlers.onStop() : handlers.onPause();
      });
    } catch {
    }
  } catch (err: any) {
    audioLogger.warn("Error registering MediaSession action handlers:", err?.message || err);
  }
}

export function updateMediaMetadata(track: Track | null) {
  if (typeof window === "undefined" || !("mediaSession" in navigator)) return;

  if (!track) {
    navigator.mediaSession.metadata = null;
    return;
  }

  try {
    const artwork: MediaImage[] = [];
    if (track.artworkUrl) {
      artwork.push(
        { src: track.artworkUrl, sizes: "96x96", type: "image/jpeg" },
        { src: track.artworkUrl, sizes: "128x128", type: "image/jpeg" },
        { src: track.artworkUrl, sizes: "256x256", type: "image/jpeg" },
        { src: track.artworkUrl, sizes: "512x512", type: "image/jpeg" }
      );
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || "Cloudio",
      artwork,
    });
  } catch (err: any) {
    audioLogger.warn("Failed to set MediaMetadata:", err?.message || err);
  }
}

export function setMediaSessionPlaybackState(state: "playing" | "paused" | "none") {
  if (typeof window === "undefined" || !("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch (err: any) {
  }
}

export function setMediaSessionPosition(
  position: number,
  duration: number,
  playbackRate: number = 1
) {
  if (
    typeof window === "undefined" ||
    !("mediaSession" in navigator) ||
    typeof navigator.mediaSession.setPositionState !== "function"
  ) {
    return;
  }

  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isFinite(position) ||
    position < 0
  ) {
    return;
  }

  const safePosition = Math.min(position, duration);

  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1,
      position: safePosition,
    });
  } catch (err) {
  }
}
