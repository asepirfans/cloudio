"use client";

import Image from "next/image";
import { Play, Pause, ListMusic, Loader2 } from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { AudioEqualizer } from "@/components/ui/AudioEqualizer";
import { FullPlayer } from "./FullPlayer";

export function MiniPlayer() {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    status,
    currentTime,
    duration,
    showFullPlayer,
    setShowFullPlayer,
    openQueue,
    queuePulse,
  } = usePlayerStore();
  const palette = useArtworkPalette(currentTrack?.artworkUrl);

  if (!currentTrack) return null;

  const progress =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const isLoading = status === "RESOLVING" || status === "LOADING" || isBuffering;

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    usePlayerStore.getState().togglePlay();
  };

  return (
    <>
      {!showFullPlayer && (
        <div
          className="fixed left-0 right-0 z-30 md:hidden px-2.5 animate-in fade-in slide-in-from-bottom-2 duration-200"
          style={{ bottom: "calc(4.15rem + env(safe-area-inset-bottom))" }}
        >
          <div
            role="button"
            tabIndex={0}
            className="w-full block cursor-pointer active:scale-[0.99] transition-transform"
            onClick={() => setShowFullPlayer(true)}
            onKeyDown={(e) => e.key === "Enter" && setShowFullPlayer(true)}
            aria-label={`Sedang diputar: ${currentTrack.title} oleh ${currentTrack.artist}. Ketuk untuk buka layar penuh.`}
          >
            <div
              className="rounded-2xl border overflow-hidden shadow-[0_12px_32px_rgba(0,0,0,0.58)] backdrop-blur-xl transition-all duration-700"
              style={{
                background: `linear-gradient(105deg, rgba(${palette.accentRgb}, 0.16) 0%, rgba(22, 22, 25, 0.94) 52%, rgba(18, 18, 21, 0.96) 100%)`,
                borderColor: "rgba(255, 255, 255, 0.1)",
              }}
            >
              <div className="flex items-center gap-3 px-3 py-2.5">
                <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 bg-overlay border border-white/10 shadow-md">
                  {currentTrack.artworkUrl ? (
                    <Image
                      src={currentTrack.artworkUrl}
                      alt={`${currentTrack.title} artwork`}
                      width={44}
                      height={44}
                      className="w-full h-full object-cover"
                      unoptimized
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div
                      className="w-full h-full"
                      style={{ backgroundColor: "var(--color-overlay)" }}
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0 text-left">
                  <div className="flex items-center gap-1.5">
                    {isPlaying && (
                      <AudioEqualizer
                        isPlaying={isPlaying}
                        size="xs"
                        color={palette.accentHex}
                        bars={3}
                      />
                    )}
                    <p className="text-[13px] font-semibold text-[#f4f2ee] truncate leading-tight">
                      {currentTrack.title}
                    </p>
                  </div>
                  <p className="text-[11px] text-[#a6a39e] truncate mt-0.5 leading-tight">
                    {currentTrack.artist}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openQueue();
                  }}
                  className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-all shrink-0 text-white/60 hover:text-white active:scale-90 touch-manipulation cursor-pointer ${
                    queuePulse ? "text-[#42b4ec] scale-110" : ""
                  }`}
                  aria-label="Buka antrean"
                  title="Buka antrean putar"
                >
                  <ListMusic size={19} strokeWidth={1.9} aria-hidden="true" />
                  {queuePulse && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#42b4ec] animate-ping" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="w-9 h-9 rounded-full bg-[#f4f2ee] text-[#101012] flex items-center justify-center shrink-0 shadow-sm active:scale-90 transition-transform touch-manipulation cursor-pointer"
                  aria-label={isPlaying || isLoading ? "Jeda" : "Putar"}
                >
                  {isLoading ? (
                    <Loader2 size={17} className="animate-spin" aria-hidden="true" />
                  ) : isPlaying ? (
                    <Pause size={17} className="fill-[#101012]" strokeWidth={0} aria-hidden="true" />
                  ) : (
                    <Play size={17} className="fill-[#101012] ml-0.5" strokeWidth={0} aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="px-3 pb-1.5">
                <div className="h-[2.5px] w-full rounded-full overflow-hidden bg-white/[0.1]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progress}%`,
                      backgroundColor: palette.accentHex,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <FullPlayer open={showFullPlayer} onClose={() => setShowFullPlayer(false)} />
    </>
  );
}
