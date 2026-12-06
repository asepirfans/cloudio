"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ChevronDown,
  Music2,
  Mic2,
  ListMusic,
  ArrowDownToLine,
  Loader2,
  MoreHorizontal,
  Heart,
  Moon,
} from "lucide-react";
import { clsx } from "clsx";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { downloadTrackAsMp3 } from "@/services/mp3-export";
import { requestScreenWakeLock, releaseScreenWakeLock } from "@/player/background-audio";
import { AudioEqualizer } from "@/components/ui/AudioEqualizer";
import { TrackActionsModal } from "@/components/track/TrackActionsModal";
import { PlayerControls } from "./PlayerControls";
import { SeekBar } from "./SeekBar";
import { QueuePanel } from "./QueuePanel";
import { LyricsPanel } from "./LyricsPanel";
import { SleepTimerModal, formatSleepCountdown } from "./SleepTimerModal";

interface FullPlayerProps {
  open: boolean;
  onClose: () => void;
}

export function FullPlayer({ open, onClose }: FullPlayerProps) {
  const {
    currentTrack,
    isPlaying,
    queue,
    showQueue,
    showLyrics,
    setShowQueue,
    setShowLyrics,
    sleepTimerMode,
    sleepTimerEndsAt,
    showQueueToast,
  } = usePlayerStore();
  const isLiked = usePlaylistStore((s) =>
    currentTrack ? s.likedTracks.some((t) => t.id === currentTrack.id) : false
  );
  const toggleLike = usePlaylistStore((s) => s.toggleLike);
  const [isDesktop, setIsDesktop] = useState(false);
  const [mp3Progress, setMp3Progress] = useState<number | null>(null);
  const [showActionsModal, setShowActionsModal] = useState(false);
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const [sleepNow, setSleepNow] = useState(Date.now());
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const palette = useArtworkPalette(currentTrack?.artworkUrl);

  useEffect(() => {
    if (!open || sleepTimerMode !== "duration" || !sleepTimerEndsAt) return;
    setSleepNow(Date.now());
    const id = setInterval(() => setSleepNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open, sleepTimerMode, sleepTimerEndsAt]);

  const handleToggleLike = () => {
    if (!currentTrack) return;
    const nowLiked = toggleLike(currentTrack);
    showQueueToast(
      nowLiked ? "Disimpan ke Lagu Disukai" : "Dihapus dari Lagu Disukai",
      currentTrack.title
    );
  };

  const handleDownloadMp3 = async () => {
    if (!currentTrack || mp3Progress !== null) return;
    setMp3Progress(5);
    showQueueToast("Menyiapkan file MP3...", currentTrack.title);
    try {
      await downloadTrackAsMp3(currentTrack, ({ percent }) => setMp3Progress(percent));
      showQueueToast("File MP3 siap diunduh", currentTrack.title);
    } catch (err) {
      console.error("[FullPlayer] MP3 export error:", err);
      showQueueToast("Gagal mengunduh file MP3", currentTrack.title);
    } finally {
      setMp3Progress(null);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (open) {
      requestScreenWakeLock();
      setDragOffsetY(0);
    } else {
      releaseScreenWakeLock();
      setShowActionsModal(false);
      setDragOffsetY(0);
    }
    return () => {
      releaseScreenWakeLock();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showActionsModal) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, showActionsModal]);

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? dragStartYRef.current;
    const delta = Math.max(0, currentY - dragStartYRef.current);
    setDragOffsetY(delta);
  };

  const handleHeaderTouchEnd = () => {
    if (dragOffsetY > 90) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      onClose();
      return;
    }
    setDragOffsetY(0);
    dragStartYRef.current = null;
  };

  if (!currentTrack) return null;

  const desktopRightMode: "lyrics" | "queue" = showQueue ? "queue" : "lyrics";

  const desktopRightTabSwitcher = (
    <div className="flex items-center gap-1 bg-white/[0.06] p-1 rounded-full border border-white/[0.08]">
      <button
        type="button"
        onClick={() => {
          setShowLyrics(true);
          setShowQueue(false);
        }}
        className={clsx(
          "flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer",
          desktopRightMode === "lyrics"
            ? "text-[#090b0e] shadow-sm"
            : "text-white/65 hover:text-white"
        )}
        style={
          desktopRightMode === "lyrics"
            ? { backgroundColor: palette.accentHex }
            : undefined
        }
      >
        <Mic2 size={13} />
        <span>Lirik</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setShowQueue(true);
          setShowLyrics(false);
        }}
        className={clsx(
          "flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer",
          desktopRightMode === "queue"
            ? "text-[#090b0e] shadow-sm"
            : "text-white/65 hover:text-white"
        )}
        style={
          desktopRightMode === "queue"
            ? { backgroundColor: palette.accentHex }
            : undefined
        }
      >
        <ListMusic size={13} />
        <span>Antrean</span>
        <span
          className={clsx(
            "text-[10px] font-mono px-1.5 py-0.2 rounded-full",
            desktopRightMode === "queue"
              ? "bg-black/15 text-black"
              : "bg-white/10 text-white/60"
          )}
        >
          {queue.length}
        </span>
      </button>
    </div>
  );

  return (
    <div
      className={clsx(
        "fixed inset-0 z-[60] flex flex-col select-none w-full max-w-full overflow-hidden",
        dragOffsetY === 0 ? "transition-all duration-300 ease-out" : "",
        open ? "opacity-100 pointer-events-auto" : "translate-y-full opacity-0 pointer-events-none"
      )}
      style={{
        backgroundColor: "rgba(12, 12, 14, 0.98)",
        backdropFilter: "blur(32px)",
        WebkitBackdropFilter: "blur(32px)",
        transform: open
          ? dragOffsetY > 0
            ? `translateY(${dragOffsetY}px)`
            : "translateY(0)"
          : undefined,
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
    >
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        {currentTrack.artworkUrl && (
          <Image
            src={currentTrack.artworkUrl}
            alt=""
            fill
            className="object-cover scale-125 blur-3xl opacity-[0.2] saturate-110 transition-opacity duration-700"
            unoptimized
            referrerPolicy="no-referrer"
          />
        )}
        <div
          className="absolute inset-0 transition-all duration-700"
          style={{
            background: `radial-gradient(ellipse at 25% 24%, rgba(${palette.accentRgb}, 0.16) 0%, rgba(13, 13, 15, 0.82) 54%, rgba(11, 11, 13, 0.96) 100%)`,
          }}
        />
      </div>

      {isDesktop ? (
        <div className="relative z-10 flex flex-col flex-1 min-h-0 w-full max-w-7xl mx-auto px-10 xl:px-14 pt-6 pb-8">
          <div className="flex items-center justify-between shrink-0 mb-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] transition-all active:scale-95 cursor-pointer"
              aria-label="Tutup tampilan penuh"
            >
              <ChevronDown size={16} />
              <span>Tutup</span>
              <span className="ml-1 text-[10px] font-mono text-white/35 bg-white/[0.06] px-1.5 py-0.5 rounded">
                ESC
              </span>
            </button>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowSleepTimer(true)}
                className={clsx(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all active:scale-95 cursor-pointer",
                  sleepTimerMode !== "off"
                    ? "bg-[#42b4ec]/15 text-[#42b4ec] border-[#42b4ec]/30"
                    : "bg-white/[0.06] text-white/70 hover:text-white border-white/[0.08] hover:bg-white/[0.12]"
                )}
                aria-label="Sleep Timer"
              >
                <Moon size={13} />
                <span>
                  {sleepTimerMode === "duration" && sleepTimerEndsAt
                    ? formatSleepCountdown(sleepTimerEndsAt, sleepNow)
                    : sleepTimerMode === "track"
                    ? "Akhir lagu"
                    : "Sleep Timer"}
                </span>
              </button>

              <div className="flex items-center gap-2 text-xs text-white/55">
                <AudioEqualizer
                  isPlaying={isPlaying}
                  size="xs"
                  color={palette.accentHex}
                  bars={4}
                />
                <span className="uppercase tracking-widest text-[10px] font-semibold">
                  {isPlaying ? "Sedang Diputar" : "Dijeda"}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-10 xl:gap-14 flex-1 min-h-0 items-center">
            <div className="col-span-5 flex flex-col justify-center w-full max-w-[380px] mx-auto">
              <div
                className={clsx(
                  "relative w-full aspect-square rounded-2xl overflow-hidden border border-white/[0.1] bg-white/[0.04] shadow-[0_24px_60px_rgba(0,0,0,0.62)] transition-transform duration-500",
                  isPlaying ? "scale-100" : "scale-[0.96] opacity-90"
                )}
              >
                {currentTrack.artworkUrl ? (
                  <Image
                    src={currentTrack.artworkUrl}
                    alt={`${currentTrack.title} artwork`}
                    width={420}
                    height={420}
                    className="w-full h-full object-cover select-none"
                    priority
                    unoptimized
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-surface text-muted">
                    <Music2 size={60} />
                  </div>
                )}
              </div>

              <div className="w-full mt-6 mb-5 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 text-left">
                  <h2
                    className="text-2xl xl:text-[26px] font-bold tracking-tight text-[#f4f2ee] truncate leading-snug"
                    title={currentTrack.title}
                  >
                    {currentTrack.title}
                  </h2>
                  <p
                    className="text-sm xl:text-base font-medium truncate mt-1 transition-colors duration-500"
                    style={{ color: palette.softTextHex }}
                  >
                    {currentTrack.artist}
                  </p>
                  {currentTrack.album && (
                    <p className="text-xs text-white/40 truncate mt-1">
                      {currentTrack.album}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0 mt-1">
                  <button
                    type="button"
                    onClick={handleToggleLike}
                    className={clsx(
                      "w-9 h-9 rounded-full border flex items-center justify-center transition-all active:scale-90 cursor-pointer",
                      isLiked
                        ? "bg-[#f26d7d]/15 border-[#f26d7d]/35 text-[#f26d7d]"
                        : "bg-white/[0.07] hover:bg-white/[0.14] border-white/10 text-white/75 hover:text-white"
                    )}
                    aria-label={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
                    aria-pressed={isLiked}
                    title={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
                  >
                    <Heart size={16} className={isLiked ? "fill-current" : undefined} strokeWidth={2} />
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadMp3}
                    disabled={mp3Progress !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-white/85 hover:text-white text-xs font-semibold transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                    aria-label="Unduh MP3"
                    title="Unduh MP3 (192 kbps)"
                  >
                    {mp3Progress !== null ? (
                      <>
                        <Loader2 size={14} className="animate-spin text-[#42b4ec]" />
                        <span className="font-mono tabular-nums">{mp3Progress}%</span>
                      </>
                    ) : (
                      <>
                        <ArrowDownToLine size={14} />
                        <span>MP3</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="w-full mb-5">
                <SeekBar />
              </div>

              <div className="w-full">
                <PlayerControls size="lg" />
              </div>
            </div>

            <div className="col-span-7 h-full max-h-[min(680px,78vh)] min-h-0 flex flex-col rounded-3xl border border-white/[0.08] bg-[#141416]/75 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.45)] overflow-hidden">
              {open ? (
                desktopRightMode === "queue" ? (
                  <QueuePanel embedded headerLeft={desktopRightTabSwitcher} />
                ) : (
                  <LyricsPanel embedded headerLeft={desktopRightTabSwitcher} />
                )
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div
            className="relative z-10 shrink-0 px-4 pb-2 w-full max-w-full"
            style={{ paddingTop: "max(0.6rem, env(safe-area-inset-top))" }}
            onTouchStart={handleHeaderTouchStart}
            onTouchMove={handleHeaderTouchMove}
            onTouchEnd={handleHeaderTouchEnd}
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-2.5" aria-hidden="true" />

            <div className="grid grid-cols-[44px_1fr_44px] items-center">
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 -ml-1 rounded-full text-white/75 hover:text-white active:scale-90 flex items-center justify-center transition-transform cursor-pointer touch-manipulation"
                aria-label="Tutup tampilan penuh"
              >
                <ChevronDown size={24} />
              </button>

              <div className="min-w-0 flex justify-center">
                {showLyrics || showQueue ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowLyrics(false);
                      setShowQueue(false);
                    }}
                    className="flex items-center gap-2.5 min-w-0 max-w-full px-2 py-1 rounded-xl active:scale-95 transition-transform cursor-pointer"
                    aria-label="Kembali ke sampul lagu"
                  >
                    <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-white/15 bg-white/5 shadow-sm">
                      {currentTrack.artworkUrl ? (
                        <Image
                          src={currentTrack.artworkUrl}
                          alt=""
                          width={36}
                          height={36}
                          className="w-full h-full object-cover"
                          unoptimized
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/30">
                          <Music2 size={14} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 text-left">
                      <p className="text-[13px] font-bold text-[#f4f2ee] truncate leading-tight">
                        {currentTrack.title}
                      </p>
                      <p className="text-[11px] text-white/60 truncate leading-tight mt-0.5">
                        {currentTrack.artist}
                      </p>
                    </div>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-white/60">
                    <AudioEqualizer
                      isPlaying={isPlaying}
                      size="xs"
                      color={palette.accentHex}
                      bars={3}
                    />
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em]">
                      {isPlaying ? "Sedang Diputar" : "Dijeda"}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                {showLyrics ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowLyrics(false);
                      setShowQueue(true);
                    }}
                    className="w-10 h-10 -mr-1 rounded-full text-white/75 hover:text-white active:scale-90 flex items-center justify-center transition-transform cursor-pointer touch-manipulation"
                    aria-label="Buka antrean"
                  >
                    <ListMusic size={20} />
                  </button>
                ) : showQueue ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowQueue(false);
                      setShowLyrics(true);
                    }}
                    className="w-10 h-10 -mr-1 rounded-full text-white/75 hover:text-white active:scale-90 flex items-center justify-center transition-transform cursor-pointer touch-manipulation"
                    aria-label="Buka lirik"
                  >
                    <Mic2 size={19} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowActionsModal(true)}
                    className="w-10 h-10 -mr-1 rounded-full text-white/75 hover:text-white active:scale-90 flex items-center justify-center transition-transform cursor-pointer touch-manipulation"
                    aria-label="Opsi lagu"
                  >
                    <MoreHorizontal size={21} />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="relative z-10 flex-1 flex flex-col min-h-0 w-full max-w-full overflow-hidden">
            {open && showQueue ? (
              <div className="flex-1 min-h-0 flex flex-col w-full max-w-2xl mx-auto overflow-hidden">
                <QueuePanel onClose={onClose} />
              </div>
            ) : open && showLyrics ? (
              <div className="flex-1 min-h-0 flex flex-col max-w-2xl mx-auto w-full overflow-hidden">
                <LyricsPanel onClose={onClose} />
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between px-6 pt-2 pb-4 max-w-md mx-auto w-full overflow-y-auto scrollbar-hide">
                <div className="w-full flex items-center justify-center my-auto py-3">
                  <div
                    className={clsx(
                      "relative w-[min(82vw,340px)] aspect-square rounded-2xl overflow-hidden border border-white/[0.12] shadow-[0_26px_65px_rgba(0,0,0,0.65)] bg-overlay shrink-0 transition-transform duration-500 ease-out",
                      isPlaying ? "scale-100" : "scale-[0.93] opacity-90"
                    )}
                  >
                    {currentTrack.artworkUrl ? (
                      <Image
                        src={currentTrack.artworkUrl}
                        alt={`${currentTrack.title} artwork`}
                        width={360}
                        height={360}
                        className="w-full h-full object-cover select-none"
                        priority
                        unoptimized
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-surface text-muted">
                        <Music2 size={54} />
                      </div>
                    )}
                  </div>
                </div>

                <div
                  className="w-full shrink-0 pt-2"
                  style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
                >
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="text-left min-w-0 flex-1">
                      <h2
                        className="text-[22px] font-bold truncate tracking-tight text-[#f4f2ee] leading-tight"
                        title={currentTrack.title}
                      >
                        {currentTrack.title}
                      </h2>
                      <p
                        className="text-[15px] font-medium truncate mt-1 transition-colors duration-500"
                        style={{ color: palette.softTextHex }}
                      >
                        {currentTrack.artist}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                      <button
                        type="button"
                        onClick={handleToggleLike}
                        className={clsx(
                          "w-9 h-9 rounded-full border flex items-center justify-center active:scale-90 transition-all cursor-pointer touch-manipulation",
                          isLiked
                            ? "bg-[#f26d7d]/15 border-[#f26d7d]/35 text-[#f26d7d]"
                            : "bg-white/[0.08] hover:bg-white/[0.15] border-white/10 text-[#f4f2ee]"
                        )}
                        aria-label={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
                        aria-pressed={isLiked}
                      >
                        <Heart size={16} className={isLiked ? "fill-current" : undefined} strokeWidth={2} />
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadMp3}
                        disabled={mp3Progress !== null}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-[#f4f2ee] text-xs font-semibold active:scale-95 transition-all cursor-pointer touch-manipulation disabled:opacity-60"
                        aria-label="Unduh MP3"
                      >
                        {mp3Progress !== null ? (
                          <>
                            <Loader2 size={13} className="animate-spin text-[#42b4ec]" />
                            <span className="font-mono tabular-nums">{mp3Progress}%</span>
                          </>
                        ) : (
                          <>
                            <ArrowDownToLine size={14} />
                            <span>MP3</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="w-full mb-4">
                    <SeekBar spotifyStyle showRemaining />
                  </div>

                  <div className="w-full mb-5">
                    <PlayerControls size="lg" />
                  </div>

                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowQueue(false);
                        setShowLyrics(true);
                      }}
                      className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.09] text-[#f4f2ee] text-xs font-semibold active:scale-95 transition-all cursor-pointer touch-manipulation"
                    >
                      <Mic2 size={15} className="text-[#42b4ec]" />
                      <span>Lirik</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowLyrics(false);
                        setShowQueue(true);
                      }}
                      className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.09] text-[#f4f2ee] text-xs font-semibold active:scale-95 transition-all cursor-pointer touch-manipulation"
                    >
                      <ListMusic size={15} className="text-[#42b4ec]" />
                      <span>Antrean ({queue.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSleepTimer(true)}
                      className={clsx(
                        "flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-semibold active:scale-95 transition-all cursor-pointer touch-manipulation",
                        sleepTimerMode !== "off"
                          ? "bg-[#42b4ec]/15 border-[#42b4ec]/35 text-[#42b4ec]"
                          : "bg-white/[0.07] hover:bg-white/[0.12] border-white/[0.09] text-white/75"
                      )}
                      aria-label="Sleep Timer"
                      title="Sleep Timer"
                    >
                      <Moon size={15} />
                      {sleepTimerMode === "duration" && sleepTimerEndsAt ? (
                        <span className="font-mono text-[11px] tabular-nums">
                          {formatSleepCountdown(sleepTimerEndsAt, sleepNow)}
                        </span>
                      ) : sleepTimerMode === "track" ? (
                        <span className="text-[11px]">1</span>
                      ) : null}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <TrackActionsModal
        track={currentTrack}
        isOpen={showActionsModal}
        onClose={() => setShowActionsModal(false)}
      />
      <SleepTimerModal
        open={showSleepTimer}
        onClose={() => setShowSleepTimer(false)}
      />
    </div>
  );
}
