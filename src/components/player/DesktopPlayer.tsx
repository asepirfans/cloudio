"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Volume2, VolumeX, ListMusic, Mic2, Maximize2, Music2, Search, ArrowDownToLine, Loader2, Heart, Moon } from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";
import { useOfflineStorage } from "@/hooks/useOfflineStorage";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { downloadTrackAsMp3 } from "@/services/mp3-export";
import { AudioEqualizer } from "@/components/ui/AudioEqualizer";
import { PlayerControls } from "./PlayerControls";
import { SeekBar } from "./SeekBar";
import { FullPlayer } from "./FullPlayer";
import { SleepTimerModal, formatSleepCountdown } from "./SleepTimerModal";

export function DesktopPlayer() {
  const {
    currentTrack,
    isPlaying,
    queue,
    volume,
    isMuted,
    setVolume,
    toggleMute,
    setShowFullPlayer,
    showFullPlayer,
    setShowQueue,
    setShowLyrics,
    showQueue,
    showLyrics,
    queuePulse,
    sleepTimerMode,
    sleepTimerEndsAt,
    showQueueToast,
  } = usePlayerStore();
  const isLiked = usePlaylistStore((s) =>
    currentTrack ? s.likedTracks.some((t) => t.id === currentTrack.id) : false
  );
  const toggleLike = usePlaylistStore((s) => s.toggleLike);
  const { checkIsOffline } = useOfflineStorage();
  const palette = useArtworkPalette(currentTrack?.artworkUrl);
  const [mp3Progress, setMp3Progress] = useState<number | null>(null);
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const [sleepNow, setSleepNow] = useState(Date.now());

  useEffect(() => {
    if (sleepTimerMode !== "duration" || !sleepTimerEndsAt) return;
    setSleepNow(Date.now());
    const id = setInterval(() => setSleepNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [sleepTimerMode, sleepTimerEndsAt]);

  const handleToggleLike = () => {
    if (!currentTrack) return;
    const nowLiked = toggleLike(currentTrack);
    showQueueToast(
      nowLiked ? "Disimpan ke Lagu Disukai" : "Dihapus dari Lagu Disukai",
      currentTrack.title
    );
  };

  const handleDownloadCurrentMp3 = async () => {
    if (!currentTrack || mp3Progress !== null) return;
    setMp3Progress(5);
    showQueueToast("Menyiapkan file MP3...", currentTrack.title);
    try {
      await downloadTrackAsMp3(currentTrack, ({ percent }) => setMp3Progress(percent));
      showQueueToast("File MP3 siap diunduh", currentTrack.title);
    } catch (err) {
      console.error("[DesktopPlayer] MP3 export error:", err);
      showQueueToast("Gagal mengunduh file MP3", currentTrack.title);
    } finally {
      setMp3Progress(null);
    }
  };

  if (!currentTrack) {
    return (
      <div className="hidden md:flex h-20 rounded-2xl border border-white/[0.07] bg-[#131315] items-center justify-between px-6 shrink-0">
        <div className="flex items-center gap-3 text-white/45">
          <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/[0.07] flex items-center justify-center text-[#42b4ec]/80">
            <Music2 size={18} aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-medium text-[#f4f2ee]/85">Belum ada lagu diputar</p>
            <p className="text-xs text-[#8d8a85]">Pilih lagu di Beranda atau cari judul favoritmu</p>
          </div>
        </div>
        <Link
          href="/search"
          className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.09] text-[#f4f2ee] text-xs font-semibold transition-colors"
        >
          <Search size={14} aria-hidden="true" />
          <span>Cari Lagu</span>
        </Link>
      </div>
    );
  }

  const isOffline = checkIsOffline(currentTrack.id);
  const volumePercent = Math.round((isMuted ? 0 : volume) * 100);

  return (
    <>
      <div
        className="hidden md:flex h-[88px] rounded-2xl border backdrop-blur-md items-center px-5 gap-6 shrink-0 z-40 shadow-xl shadow-black/45 transition-all duration-700"
        style={{
          background: `linear-gradient(90deg, rgba(${palette.accentRgb}, 0.09) 0%, #141416 34%, #141416 100%)`,
          borderColor: "rgba(255, 255, 255, 0.08)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0 w-64 lg:w-72 shrink-0">
          <button
            type="button"
            className="flex items-center gap-3.5 min-w-0 flex-1 cursor-pointer group text-left"
            onClick={() => {
              setShowLyrics(false);
              setShowQueue(false);
              setShowFullPlayer(true);
            }}
            aria-label={`Sedang diputar: ${currentTrack.title}. Klik untuk layar penuh.`}
          >
            <div className="relative w-[52px] h-[52px] rounded-xl overflow-hidden shrink-0 shadow-md shadow-black/50 border border-white/10">
              {currentTrack.artworkUrl ? (
                <Image
                  src={currentTrack.artworkUrl}
                  alt=""
                  width={52}
                  height={52}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                  unoptimized
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-full h-full bg-white/[0.06]" />
              )}
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <Maximize2 size={15} className="text-white" aria-hidden="true" />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {isPlaying && (
                  <AudioEqualizer
                    isPlaying={isPlaying}
                    size="xs"
                    color={palette.accentHex}
                    bars={3}
                  />
                )}
                <p className="text-sm font-semibold text-white truncate group-hover:text-sky-400 transition-colors">
                  {currentTrack.title}
                </p>
                {isOffline && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-400/25 shrink-0">
                    Offline
                  </span>
                )}
              </div>
              <p className="text-xs text-white/55 truncate mt-0.5">
                {currentTrack.artist}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleToggleLike}
            className={`p-2 rounded-full transition-all active:scale-90 shrink-0 cursor-pointer ${
              isLiked
                ? "text-[#f26d7d] bg-[#f26d7d]/10"
                : "text-white/45 hover:text-white hover:bg-white/[0.07]"
            }`}
            aria-label={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
            aria-pressed={isLiked}
            title={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
          >
            <Heart size={16} className={isLiked ? "fill-current" : undefined} strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center gap-1.5 min-w-0 max-w-xl mx-auto">
          <PlayerControls size="sm" />
          <div className="w-full">
            <SeekBar inline />
          </div>
        </div>

        <div className="flex items-center gap-2 w-80 lg:w-[340px] shrink-0 justify-end">
          <button
            type="button"
            onClick={() => setShowSleepTimer(true)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
              sleepTimerMode !== "off"
                ? "bg-[#42b4ec]/15 text-[#42b4ec] border-[#42b4ec]/30"
                : "bg-white/[0.03] text-white/60 border-white/[0.06] hover:text-white hover:bg-white/[0.08]"
            }`}
            aria-label="Sleep Timer"
            title="Sleep Timer"
          >
            <Moon size={14} strokeWidth={1.9} aria-hidden="true" />
            {sleepTimerMode === "duration" && sleepTimerEndsAt ? (
              <span className="font-mono text-[11px] tabular-nums">
                {formatSleepCountdown(sleepTimerEndsAt, sleepNow)}
              </span>
            ) : sleepTimerMode === "track" ? (
              <span className="text-[11px] whitespace-nowrap">1 lagu</span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={handleDownloadCurrentMp3}
            disabled={mp3Progress !== null}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border bg-white/[0.03] text-white/65 border-white/[0.06] hover:text-sky-300 hover:bg-sky-500/10 hover:border-sky-400/25 transition-all cursor-pointer disabled:opacity-60"
            aria-label="Unduh lagu yang sedang diputar sebagai MP3"
            title="Unduh MP3 (192 kbps)"
          >
            {mp3Progress !== null ? (
              <>
                <Loader2 size={14} className="animate-spin text-sky-400" aria-hidden="true" />
                <span className="font-mono text-[11px] tabular-nums text-sky-300">{mp3Progress}%</span>
              </>
            ) : (
              <>
                <ArrowDownToLine size={15} strokeWidth={1.9} aria-hidden="true" />
                <span className="hidden xl:inline">MP3</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (showFullPlayer && showLyrics) {
                setShowFullPlayer(false);
                setShowLyrics(false);
              } else {
                setShowQueue(false);
                setShowLyrics(true);
                setShowFullPlayer(true);
              }
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
              showFullPlayer && showLyrics
                ? "bg-sky-500/15 text-sky-400 border-sky-400/30"
                : "bg-white/[0.03] text-white/60 border-white/[0.06] hover:text-white hover:bg-white/[0.08]"
            }`}
            aria-label="Tampilkan lirik"
            aria-pressed={showFullPlayer && showLyrics}
            title="Lirik Lagu"
          >
            <Mic2 size={15} strokeWidth={1.9} aria-hidden="true" />
            <span className="hidden lg:inline">Lirik</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (showFullPlayer && showQueue) {
                setShowFullPlayer(false);
                setShowQueue(false);
              } else {
                setShowLyrics(false);
                setShowQueue(true);
                setShowFullPlayer(true);
              }
            }}
            className={`relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
              showFullPlayer && showQueue
                ? "bg-sky-500/15 text-sky-400 border-sky-400/30"
                : queuePulse
                ? "scale-105 bg-sky-500/20 text-sky-300 border-sky-400/40"
                : "bg-white/[0.03] text-white/60 border-white/[0.06] hover:text-white hover:bg-white/[0.08]"
            }`}
            aria-label="Tampilkan antrean"
            aria-pressed={showFullPlayer && showQueue}
            title="Antrean Putar"
          >
            <ListMusic size={15} strokeWidth={1.9} aria-hidden="true" />
            <span className="font-mono text-[11px] tabular-nums">{queue.length}</span>
            {queuePulse && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-sky-400 animate-ping" />
            )}
          </button>

          <div className="flex items-center gap-1.5 pl-1">
            <button
              type="button"
              onClick={toggleMute}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.06] transition-fast cursor-pointer"
              aria-label={isMuted ? "Unmute" : "Mute"}
              title={`Volume ${volumePercent}%`}
            >
              {isMuted || volume === 0 ? (
                <VolumeX size={16} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Volume2 size={16} strokeWidth={1.8} aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(parseFloat(e.target.value))}
              className="w-20 h-1 accent-[#38bdf8] cursor-pointer"
              aria-label="Volume"
            />
          </div>
        </div>
      </div>

      <FullPlayer open={showFullPlayer} onClose={() => setShowFullPlayer(false)} />
      <SleepTimerModal open={showSleepTimer} onClose={() => setShowSleepTimer(false)} />
    </>
  );
}
