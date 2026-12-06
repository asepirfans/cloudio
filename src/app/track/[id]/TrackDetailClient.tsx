"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Play,
  Pause,
  ListPlus,
  Share2,
  Check,
  MoreHorizontal,
  Clock,
  Disc,
  Radio,
  ArrowDownToLine,
  Loader2,
  Heart,
} from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { playTrackDirectly, getAudio } from "@/player/audio-engine";
import { downloadTrackAsMp3 } from "@/services/mp3-export";
import { TrackActionsModal } from "@/components/track/TrackActionsModal";
import { TrackRow } from "@/components/track/TrackRow";
import type { Track } from "@/types/music";

interface TrackDetailClientProps {
  track: Track;
}

function formatDuration(seconds?: number): string {
  if (!seconds) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function TrackDetailClient({ track }: TrackDetailClientProps) {
  const router = useRouter();
  const [justAdded, setJustAdded] = useState(false);
  const [mp3Progress, setMp3Progress] = useState<number | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [relatedTracks, setRelatedTracks] = useState<Track[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(true);
  const { currentTrack, isPlaying, playNext, showQueueToast } = usePlayerStore();
  const isLiked = usePlaylistStore((s) => s.likedTracks.some((t) => t.id === track.id));
  const toggleLike = usePlaylistStore((s) => s.toggleLike);
  const palette = useArtworkPalette(track.artworkUrl);

  const isCurrentActive = currentTrack?.id === track.id;

  useEffect(() => {
    let cancelled = false;
    setLoadingRelated(true);
    const params = new URLSearchParams({
      trackId: track.id,
      artist: track.artist,
    });
    fetch(`/api/recommendations?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : { tracks: [] }))
      .then((data) => {
        if (!cancelled) {
          const list = Array.isArray(data.tracks) ? (data.tracks as Track[]) : [];
          setRelatedTracks(list.filter((t) => t.id !== track.id).slice(0, 12));
        }
      })
      .catch(() => {
        if (!cancelled) setRelatedTracks([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingRelated(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track.id, track.artist]);

  const handlePlay = () => {
    if (isCurrentActive && isPlaying) {
      const audio = getAudio();
      audio.pause();
      usePlayerStore.getState().pause();
      return;
    }

    playTrackDirectly(track, {
      useSmartQueue: true,
    });
    showQueueToast("Memutar lagu", track.title);
  };

  const handleAddToQueue = () => {
    if (!currentTrack) {
      playTrackDirectly(track, { queue: [track], index: 0 });
      showQueueToast("Lagu mulai diputar", track.title);
    } else {
      playNext(track);
      showQueueToast("Ditambahkan ke antrean berikutnya", track.title);
    }

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try {
        navigator.vibrate(35);
      } catch {}
    }

    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 2000);
  };

  const handleDownloadMp3 = async () => {
    if (mp3Progress !== null) return;
    setMp3Progress(5);
    showQueueToast("Menyiapkan file MP3...", track.title);
    try {
      await downloadTrackAsMp3(track, ({ percent }) => {
        setMp3Progress(percent);
      });
      showQueueToast("File MP3 siap diunduh", track.title);
    } catch (err) {
      console.error("[TrackDetail] MP3 download error:", err);
      showQueueToast("Gagal mengunduh file MP3", track.title);
    } finally {
      setMp3Progress(null);
    }
  };

  const handleShare = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const shareUrl = `${origin}/track/${encodeURIComponent(track.id)}`;
    const shareText = `${track.title} oleh ${track.artist} di Cloudio`;

    let shared = false;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${track.title} - ${track.artist}`,
          text: shareText,
          url: shareUrl,
        });
        shared = true;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }

    if (!shared) {
      let copied = false;
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(shareUrl);
          copied = true;
        } catch {}
      }

      if (!copied && typeof document !== "undefined") {
        try {
          const textarea = document.createElement("textarea");
          textarea.value = shareUrl;
          textarea.style.position = "fixed";
          textarea.style.left = "-9999px";
          textarea.style.top = "0";
          textarea.setAttribute("readonly", "");
          document.body.appendChild(textarea);
          textarea.select();
          textarea.setSelectionRange(0, 99999);
          copied = document.execCommand("copy");
          document.body.removeChild(textarea);
        } catch {}
      }

      showQueueToast("Tautan lagu disalin ke clipboard", track.title);
    }
  };

  return (
    <div className="min-h-screen pb-32 md:pb-10 w-full max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-[max(1rem,env(safe-area-inset-top))] md:pt-7 overflow-x-hidden">
      <button
        type="button"
        onClick={() => {
          if (typeof window !== "undefined" && window.history.length > 1) {
            router.back();
          } else {
            router.push("/");
          }
        }}
        className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-white/75 hover:text-white transition-fast text-xs font-medium mb-5 cursor-pointer active:scale-95"
        aria-label="Kembali"
      >
        <ArrowLeft size={15} />
        <span>Kembali</span>
      </button>

      <div className="lg:grid lg:grid-cols-12 lg:gap-8 xl:gap-10 lg:items-start">
        <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-7 mb-7 lg:mb-0">
          <div
            className="relative overflow-hidden rounded-2xl lg:rounded-3xl p-5 lg:p-6 border border-white/[0.08] shadow-xl shadow-black/40 transition-all duration-700"
            style={{
              background: `linear-gradient(180deg, rgba(${palette.accentRgb}, 0.13) 0%, #161618 52%, #131315 100%)`,
            }}
          >
            <div className="relative z-10 flex flex-col sm:flex-row lg:flex-col items-center sm:items-end lg:items-start gap-5 lg:gap-6">
              <div className="w-52 h-52 sm:w-52 sm:h-52 lg:w-full lg:h-auto lg:aspect-square lg:max-w-[300px] lg:mx-auto rounded-2xl overflow-hidden shrink-0 bg-white/5 relative border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.55)]">
                {track.artworkUrl ? (
                  <Image
                    src={track.artworkUrl}
                    alt={`${track.title} cover`}
                    width={320}
                    height={320}
                    priority
                    className="w-full h-full object-cover"
                    unoptimized
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/20">
                    <Disc size={64} />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0 w-full text-center sm:text-left">
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold uppercase tracking-wider mb-2.5 transition-colors duration-500"
                  style={{
                    backgroundColor: `rgba(${palette.accentRgb}, 0.16)`,
                    borderColor: `rgba(${palette.accentRgb}, 0.34)`,
                    color: palette.softTextHex,
                  }}
                >
                  <span>Trek Musik</span>
                </div>

                <h1 className="text-2xl sm:text-3xl lg:text-[26px] font-bold tracking-tight text-white mb-1.5 line-clamp-2 leading-tight">
                  {track.title}
                </h1>

                <p
                  className="text-sm sm:text-base font-semibold mb-2 truncate transition-colors duration-500"
                  style={{ color: palette.softTextHex }}
                >
                  {track.artist}
                </p>

                <div className="flex items-center justify-center sm:justify-start gap-3 text-xs text-white/45">
                  {track.album && <span className="truncate max-w-[200px]">{track.album}</span>}
                  {track.duration ? (
                    <span className="inline-flex items-center gap-1 font-mono shrink-0">
                      <Clock size={12} />
                      <span>{formatDuration(track.duration)}</span>
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 mt-5">
                  <button
                    type="button"
                    onClick={handlePlay}
                    className="flex-1 sm:flex-none lg:flex-1 flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-[#090b0e] font-semibold text-sm hover:brightness-110 active:scale-95 transition-all touch-manipulation cursor-pointer"
                    style={{
                      backgroundColor: palette.accentHex,
                    }}
                    aria-label={isCurrentActive && isPlaying ? "Jeda lagu" : "Putar lagu"}
                  >
                    {isCurrentActive && isPlaying ? (
                      <>
                        <Pause size={17} fill="currentColor" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play size={17} fill="currentColor" />
                        <span>Putar Sekarang</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nowLiked = toggleLike(track);
                      showQueueToast(
                        nowLiked ? "Disimpan ke Lagu Disukai" : "Dihapus dari Lagu Disukai",
                        track.title
                      );
                    }}
                    className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all touch-manipulation cursor-pointer active:scale-90 ${
                      isLiked
                        ? "bg-[#f26d7d]/15 border-[#f26d7d]/35 text-[#f26d7d]"
                        : "bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-white/80 hover:text-white"
                    }`}
                    aria-label={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
                    aria-pressed={isLiked}
                    title={isLiked ? "Hapus dari Lagu Disukai" : "Simpan ke Lagu Disukai"}
                  >
                    <Heart size={16} className={isLiked ? "fill-current" : undefined} strokeWidth={2} />
                  </button>

                  <button
                    type="button"
                    onClick={handleAddToQueue}
                    className={`flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full border transition-all touch-manipulation cursor-pointer text-xs font-semibold active:scale-95 ${
                      justAdded
                        ? "bg-sky-500/20 border-sky-400/40 text-sky-300"
                        : "bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-white"
                    }`}
                    aria-label="Masukkan ke Antrean"
                  >
                    {justAdded ? (
                      <>
                        <Check size={15} className="text-sky-400 stroke-[2.5]" />
                        <span>Masuk</span>
                      </>
                    ) : (
                      <>
                        <ListPlus size={15} />
                        <span>Antrean</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadMp3}
                    disabled={mp3Progress !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/85 hover:text-white transition-fast cursor-pointer active:scale-95 disabled:opacity-60 text-xs font-semibold"
                    aria-label="Unduh lagu sebagai MP3"
                    title="Unduh MP3 (192 kbps)"
                  >
                    {mp3Progress !== null ? (
                      <>
                        <Loader2 size={14} className="animate-spin text-sky-400" />
                        <span className="font-mono tabular-nums">{mp3Progress}%</span>
                      </>
                    ) : (
                      <>
                        <ArrowDownToLine size={15} />
                        <span>MP3</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleShare}
                    className="p-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/75 hover:text-white transition-fast cursor-pointer active:scale-95"
                    aria-label="Bagikan lagu"
                    title="Bagikan lagu"
                  >
                    <Share2 size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowMenu(true)}
                    className="p-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/75 hover:text-white transition-fast cursor-pointer active:scale-95"
                    aria-label="Opsi lainnya"
                    title="Opsi lainnya"
                  >
                    <MoreHorizontal size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>

        <section
          aria-labelledby="related-tracks-heading"
          className="lg:col-span-7 xl:col-span-8 w-full lg:rounded-3xl lg:border lg:border-white/[0.07] lg:bg-white/[0.02] lg:p-5"
        >
          <div className="flex items-center justify-between px-2 py-2 border-b border-white/[0.07] mb-3">
            <div className="flex items-center gap-2">
              <Radio size={15} className="text-sky-400" aria-hidden="true" />
              <h2
                id="related-tracks-heading"
                className="text-xs font-semibold uppercase tracking-wider text-white/60"
              >
                Lagu Terkait
              </h2>
            </div>
            {!loadingRelated && relatedTracks.length > 0 && (
              <span className="text-xs text-white/40 font-mono">
                {relatedTracks.length} lagu
              </span>
            )}
          </div>

          {loadingRelated ? (
            <div className="space-y-2 py-1">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={`rel-skel-${i}`}
                  className="flex items-center gap-3 px-2 py-2 rounded-xl animate-pulse"
                >
                  <div className="w-11 h-11 rounded-lg bg-white/[0.06] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-2/3 rounded bg-white/[0.07]" />
                    <div className="h-3 w-1/3 rounded bg-white/[0.05]" />
                  </div>
                </div>
              ))}
            </div>
          ) : relatedTracks.length === 0 ? (
            <div className="py-14 text-center text-xs text-white/45">
              Tekan &ldquo;Putar Sekarang&rdquo; untuk memulai antrean radio otomatis dari lagu ini.
            </div>
          ) : (
            <div className="space-y-0.5">
              {relatedTracks.map((relTrack, idx) => (
                <TrackRow
                  key={`rel-${relTrack.id}-${idx}`}
                  track={relTrack}
                  index={idx}
                  queue={[track, ...relatedTracks]}
                  useSmartQueue
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <TrackActionsModal
        track={track}
        isOpen={showMenu}
        onClose={() => setShowMenu(false)}
      />
    </div>
  );
}
