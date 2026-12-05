"use client";

import { useState } from "react";
import Image from "next/image";
import { Play, ListPlus, Check } from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { playTrackDirectly } from "@/player/audio-engine";
import { AudioEqualizer } from "@/components/ui/AudioEqualizer";
import type { Track } from "@/types/music";

interface TrackCardProps {
  track: Track;
  queue?: Track[];
  layout?: "scroll" | "grid";
}

export function TrackCard({ track, queue, layout = "scroll" }: TrackCardProps) {
  const [justAdded, setJustAdded] = useState(false);
  const { currentTrack, isPlaying, playNext, showQueueToast } = usePlayerStore();
  const isActive = currentTrack?.id === track.id;
  const isGrid = layout === "grid";

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (queue && queue.length > 0) {
      const idx = queue.findIndex((t) => t.id === track.id);
      playTrackDirectly(track, {
        queue,
        index: idx !== -1 ? idx : 0,
      });
    } else {
      playTrackDirectly(track, {
        useSmartQueue: true,
      });
    }
  };

  const handleAddToQueue = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentTrack) {
      playTrackDirectly(track, { queue: [track], index: 0 });
      showQueueToast("Lagu mulai diputar & antrean aktif", track.title);
    } else {
      playNext(track);
      showQueueToast("Ditambahkan ke antrean berikutnya", track.title);
    }

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try { navigator.vibrate(35); } catch {}
    }

    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  };

  return (
    <div
      className={
        isGrid
          ? `w-36 shrink-0 snap-start md:w-full md:shrink cursor-pointer group touch-manipulation select-none active:scale-[0.98] transition-colors duration-200 md:p-3 md:rounded-2xl md:border ${
              isActive
                ? "md:bg-white/[0.07] md:border-white/[0.14]"
                : "md:bg-white/[0.025] md:hover:bg-white/[0.055] md:border-white/[0.06] md:hover:border-white/[0.12]"
            }`
          : "w-36 shrink-0 snap-start cursor-pointer group touch-manipulation select-none active:scale-[0.98] transition-transform"
      }
      role="button"
      onClick={handlePlay}
      aria-label={`Play ${track.title} by ${track.artist}`}
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && handlePlay()}
    >
      <div
        className={`relative overflow-hidden mb-2.5 bg-white/[0.04] shadow-md ${
          isGrid
            ? "w-36 h-36 md:w-full md:h-auto md:aspect-square rounded-lg md:rounded-xl"
            : "w-36 h-36 rounded-lg"
        }`}
      >
        {track.artworkUrl ? (
          <Image
            src={track.artworkUrl}
            alt=""
            width={220}
            height={220}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            unoptimized
            loading="eager"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div
            className="w-full h-full"
            style={{ backgroundColor: "var(--color-elevated)" }}
          />
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />

        <div
          className={`absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-[#42b4ec] hover:bg-[#5ac0f2] text-[#090b0e] shadow-lg shadow-black/50 flex items-center justify-center transition-all duration-200 ${
            isActive
              ? "opacity-100 translate-y-0"
              : "opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0"
          }`}
        >
          {isActive && isPlaying ? (
            <AudioEqualizer isPlaying size="sm" color="#090b0e" bars={3} />
          ) : (
            <Play size={16} className="ml-0.5 fill-[#090b0e] text-[#090b0e]" aria-hidden="true" />
          )}
        </div>

        {isActive && (
          <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-black/75 text-[#f4f2ee] border border-white/15 backdrop-blur-sm">
            <AudioEqualizer isPlaying={isPlaying} size="xs" bars={3} />
            <span>{isPlaying ? "Diputar" : "Dijeda"}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleAddToQueue}
          className={`absolute top-2 right-2 z-10 flex items-center gap-1 px-2 py-1 rounded-full transition-all touch-manipulation cursor-pointer active:scale-90 ${
            justAdded
              ? "bg-sky-400 text-black shadow-md opacity-100"
              : "bg-black/65 text-white/90 hover:text-white hover:bg-black/85 backdrop-blur-md opacity-80 md:opacity-0 md:group-hover:opacity-100 border border-white/10"
          }`}
          title="Tambahkan ke antrean berikutnya"
          aria-label={`Tambahkan ${track.title} ke antrean`}
        >
          {justAdded ? (
            <>
              <Check size={13} className="text-black stroke-[2.5]" />
              <span className="text-[10px] font-semibold text-black">Antrean</span>
            </>
          ) : (
            <>
              <ListPlus size={14} />
              <span className="text-[10px] font-medium hidden md:inline">Antrean</span>
            </>
          )}
        </button>
      </div>

      <p
        className={`text-sm font-semibold truncate transition-colors ${
          isActive ? "text-sky-400" : "text-white group-hover:text-sky-200"
        }`}
      >
        {track.title}
      </p>
      <p
        className="text-xs truncate mt-0.5"
        style={{ color: "var(--color-text-secondary)" }}
      >
        {track.artist}
      </p>
    </div>
  );
}
