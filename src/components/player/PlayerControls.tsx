"use client";

import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { usePlayerStore } from "@/stores/player-store";
import type { RepeatMode } from "@/types/music";

interface PlayerControlsProps {
  size?: "sm" | "md" | "lg";
}

export function PlayerControls({ size = "md" }: PlayerControlsProps) {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    status,
    shuffle,
    repeatMode,
    togglePlay,
    next,
    previous,
    toggleShuffle,
    setRepeatMode,
  } = usePlayerStore();

  const iconSize = size === "lg" ? 24 : size === "sm" ? 16 : 20;
  const playIconSize = size === "lg" ? 26 : size === "sm" ? 18 : 22;

  const nextRepeatMode = (current: RepeatMode): RepeatMode => {
    if (current === "off") return "queue";
    if (current === "queue") return "track";
    return "off";
  };

  const isLoading = status === "RESOLVING" || status === "LOADING" || isBuffering;

  const handlePlayPause = () => {
    usePlayerStore.getState().togglePlay();
  };

  return (
    <div
      className={clsx(
        "flex items-center w-full",
        size === "lg" ? "justify-between px-1" : "justify-center gap-2"
      )}
    >
      <button
        type="button"
        onClick={toggleShuffle}
        className={clsx(
          "touch-target rounded-full transition-colors cursor-pointer active:scale-90",
          shuffle ? "text-[#42b4ec]" : "text-white/45 hover:text-white/80"
        )}
        aria-label={shuffle ? "Shuffle on" : "Shuffle off"}
        aria-pressed={shuffle}
      >
        <Shuffle size={size === "lg" ? 20 : iconSize} strokeWidth={1.9} aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={previous}
        className="touch-target rounded-full transition-colors text-white/80 hover:text-white cursor-pointer active:scale-90"
        aria-label="Previous track"
      >
        <SkipBack size={iconSize} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={handlePlayPause}
        className={clsx(
          "rounded-full transition-transform flex items-center justify-center cursor-pointer touch-manipulation active:scale-90 shadow-lg shadow-black/35 shrink-0",
          size === "lg" ? "w-[60px] h-[60px]" : "w-11 h-11"
        )}
        style={{ backgroundColor: "var(--color-text-primary)" }}
        aria-label={isPlaying || isLoading ? "Pause" : "Play"}
        disabled={!currentTrack}
      >
        {isLoading ? (
          <Loader2
            size={playIconSize}
            className="animate-spin"
            style={{ color: "var(--color-bg)" }}
            aria-hidden="true"
          />
        ) : isPlaying ? (
          <Pause
            size={playIconSize}
            strokeWidth={0}
            fill="currentColor"
            style={{ color: "var(--color-bg)" }}
            aria-hidden="true"
          />
        ) : (
          <Play
            size={playIconSize}
            strokeWidth={0}
            fill="currentColor"
            className="translate-x-0.5"
            style={{ color: "var(--color-bg)" }}
            aria-hidden="true"
          />
        )}
      </button>

      <button
        type="button"
        onClick={next}
        className="touch-target rounded-full transition-colors text-white/80 hover:text-white cursor-pointer active:scale-90"
        aria-label="Next track"
      >
        <SkipForward size={iconSize} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => setRepeatMode(nextRepeatMode(repeatMode))}
        className={clsx(
          "touch-target rounded-full transition-colors cursor-pointer active:scale-90",
          repeatMode !== "off" ? "text-[#42b4ec]" : "text-white/45 hover:text-white/80"
        )}
        aria-label={`Repeat mode: ${repeatMode}`}
        aria-pressed={repeatMode !== "off"}
      >
        {repeatMode === "track" ? (
          <Repeat1 size={size === "lg" ? 20 : iconSize} strokeWidth={1.9} aria-hidden="true" />
        ) : (
          <Repeat size={size === "lg" ? 20 : iconSize} strokeWidth={1.9} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
