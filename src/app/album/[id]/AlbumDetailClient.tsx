"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowLeft, Play, Pause, ListPlus, Disc, Clock, Check, MoreHorizontal } from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { AudioEqualizer } from "@/components/ui/AudioEqualizer";
import { TrackActionsModal } from "@/components/track/TrackActionsModal";
import { playTrackDirectly, getAudio } from "@/player/audio-engine";
import type { AlbumDetail, Track } from "@/types/music";

interface AlbumDetailClientProps {
  album: AlbumDetail;
}

function formatDuration(seconds?: number): string {
  if (!seconds) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function calculateTotalDuration(tracks: Track[]): string {
  const totalSeconds = tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  if (!totalSeconds) return "";
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes} menit`;
}

export function AlbumDetailClient({ album }: AlbumDetailClientProps) {
  const router = useRouter();
  const [justAddedAll, setJustAddedAll] = useState(false);
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const { currentTrack, isPlaying, playNext, showQueueToast } = usePlayerStore();
  const palette = useArtworkPalette(album.artworkUrl);

  const isCurrentAlbumActive =
    Boolean(currentTrack && album.tracks.some((t) => t.id === currentTrack.id));

  const handlePlayAll = () => {
    if (!album.tracks.length) return;

    if (isCurrentAlbumActive && isPlaying) {
      const audio = getAudio();
      audio.pause();
      usePlayerStore.getState().pause();
      return;
    }

    playTrackDirectly(album.tracks[0], {
      queue: album.tracks,
      index: 0,
    });
    showQueueToast("Memutar album", album.title);
  };

  const handlePlayTrack = (track: Track, index: number) => {
    playTrackDirectly(track, {
      queue: album.tracks,
      index,
    });
  };

  const handleAddAllToQueue = () => {
    if (!album.tracks.length) return;

    for (let i = album.tracks.length - 1; i >= 0; i--) {
      playNext(album.tracks[i]);
    }

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try { navigator.vibrate(35); } catch {}
    }

    showQueueToast(
      `${album.tracks.length} lagu dimasukkan ke antrean`,
      album.title
    );

    setJustAddedAll(true);
    setTimeout(() => setJustAddedAll(false), 2000);
  };

  const handleAddSingleTrack = (track: Track, e: React.MouseEvent) => {
    e.stopPropagation();

    if (!currentTrack) {
      playTrackDirectly(track, { queue: [track], index: 0 });
      showQueueToast("Lagu mulai diputar", track.title);
    } else {
      playNext(track);
      showQueueToast("Ditambahkan ke antrean berikutnya", track.title);
    }

    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try { navigator.vibrate(35); } catch {}
    }
  };

  const totalDurationText = calculateTotalDuration(album.tracks);

  return (
    <div className="w-full max-w-3xl lg:max-w-6xl mx-auto px-4 md:px-8 pt-[max(1rem,env(safe-area-inset-top))] md:pt-7 pb-28 md:pb-10 overflow-x-hidden">
      <div className="mb-5">
        <button
          type="button"
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] transition-colors touch-manipulation cursor-pointer active:scale-95"
          aria-label="Kembali"
        >
          <ArrowLeft size={15} />
          <span>Kembali</span>
        </button>
      </div>

      <div className="lg:grid lg:grid-cols-12 lg:gap-8 xl:gap-10 lg:items-start">
        <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-7 mb-7 lg:mb-0">
          <div
            className="relative overflow-hidden rounded-2xl lg:rounded-3xl p-5 lg:p-6 border border-white/[0.08] shadow-xl shadow-black/40 transition-all duration-700"
            style={{
              background: `linear-gradient(180deg, rgba(${palette.accentRgb}, 0.13) 0%, #161618 52%, #131315 100%)`,
            }}
          >
            <div className="relative z-10 flex flex-col sm:flex-row lg:flex-col items-center sm:items-end lg:items-start gap-5 lg:gap-6">
              <div className="relative w-44 h-44 sm:w-44 sm:h-44 lg:w-full lg:h-auto lg:aspect-square lg:max-w-[300px] lg:mx-auto shrink-0 rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.55)]">
                {album.artworkUrl ? (
                  <Image
                    src={album.artworkUrl}
                    alt={album.title}
                    width={320}
                    height={320}
                    className="w-full h-full object-cover"
                    unoptimized
                    priority
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-white/5">
                    <Disc size={52} className="text-white/20" />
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
                  <Disc size={12} />
                  <span>Album</span>
                </div>

                <h1 className="text-2xl sm:text-3xl lg:text-[26px] font-bold tracking-tight text-white line-clamp-2 leading-tight mb-1.5">
                  {album.title}
                </h1>

                <p
                  className="text-sm sm:text-base font-semibold mb-2 truncate transition-colors duration-500"
                  style={{ color: palette.softTextHex }}
                >
                  {album.artist}
                </p>

                <p className="text-xs text-white/50 font-mono">
                  {album.year ? `${album.year} • ` : ""}
                  {album.tracks.length} lagu
                  {totalDurationText ? ` • ${totalDurationText}` : ""}
                </p>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 mt-5">
                  <button
                    type="button"
                    onClick={handlePlayAll}
                    className="flex-1 sm:flex-none lg:flex-1 flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-[#090b0e] text-sm font-semibold hover:brightness-110 active:scale-95 transition-all touch-manipulation cursor-pointer"
                    style={{
                      backgroundColor: palette.accentHex,
                    }}
                    aria-label="Putar Seluruh Album"
                  >
                    {isCurrentAlbumActive && isPlaying ? (
                      <>
                        <Pause size={16} fill="currentColor" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play size={16} fill="currentColor" />
                        <span>Putar Album</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleAddAllToQueue}
                    className={`flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full border text-xs font-medium transition-all touch-manipulation cursor-pointer active:scale-95 ${
                      justAddedAll
                        ? "bg-sky-500/20 text-sky-300 border-sky-400/40"
                        : "bg-white/[0.06] hover:bg-white/[0.12] text-white/85 hover:text-white border-white/10"
                    }`}
                    aria-label="Tambahkan seluruh album ke antrean"
                  >
                    {justAddedAll ? (
                      <>
                        <Check size={15} className="text-sky-400 stroke-[2.5]" />
                        <span>Masuk Antrean</span>
                      </>
                    ) : (
                      <>
                        <ListPlus size={15} />
                        <span>Antrean</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>

        <section
          aria-labelledby="album-tracks-heading"
          className="lg:col-span-7 xl:col-span-8 w-full lg:rounded-3xl lg:border lg:border-white/[0.07] lg:bg-white/[0.02] lg:p-5"
        >
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/[0.07] text-[11px] text-white/45 uppercase tracking-wider font-semibold mb-2">
            <div className="flex items-center gap-4">
              <span className="w-6 text-center">#</span>
              <h2 id="album-tracks-heading" className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                Daftar Lagu ({album.tracks.length})
              </h2>
            </div>
            <div className="flex items-center gap-2 pr-1">
              <Clock size={13} />
            </div>
          </div>

          <div className="space-y-0.5">
            {album.tracks.map((track, idx) => {
              const isActive = currentTrack?.id === track.id;

              return (
                <div
                  key={`album-track-${track.id}-${idx}`}
                  onClick={() => handlePlayTrack(track, idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && handlePlayTrack(track, idx)}
                  className={`w-full max-w-full flex items-center gap-3 px-3 py-2.5 rounded-xl group transition-colors cursor-pointer select-none touch-manipulation active:scale-[0.99] border ${
                    isActive
                      ? ""
                      : "border-transparent hover:bg-white/[0.05]"
                  }`}
                  style={
                    isActive
                      ? {
                          backgroundColor: `rgba(${palette.accentRgb}, 0.14)`,
                          borderColor: `rgba(${palette.accentRgb}, 0.28)`,
                        }
                      : undefined
                  }
                  aria-label={`Putar lagu ${track.title}`}
                >
                  <div className="w-6 flex items-center justify-center shrink-0">
                    {isActive ? (
                      <AudioEqualizer
                        isPlaying={isPlaying}
                        size="sm"
                        color={palette.accentHex}
                        bars={3}
                      />
                    ) : (
                      <>
                        <span
                          className="text-xs group-hover:hidden font-mono"
                          style={{ color: "var(--color-text-muted)" }}
                        >
                          {idx + 1}
                        </span>
                        <span
                          className="hidden group-hover:inline-block text-xs"
                          style={{ color: palette.accentHex }}
                        >
                          <Play size={12} fill="currentColor" />
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm truncate ${
                        isActive ? "font-semibold" : "font-medium text-white"
                      }`}
                      style={isActive ? { color: palette.softTextHex } : undefined}
                    >
                      {track.title}
                    </p>
                    <p className="text-xs text-white/50 truncate mt-0.5">
                      {track.artist}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleAddSingleTrack(track, e)}
                    className="shrink-0 p-2 rounded-full text-white/40 hover:text-sky-400 hover:bg-white/10 active:scale-95 transition-all touch-manipulation cursor-pointer opacity-75 lg:opacity-0 lg:group-hover:opacity-100"
                    title="Tambahkan ke antrean berikutnya"
                    aria-label={`Tambahkan ${track.title} ke antrean`}
                  >
                    <ListPlus size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuTrack(track);
                    }}
                    className="shrink-0 p-2 rounded-full text-white/45 hover:text-white hover:bg-white/10 active:scale-95 transition-all touch-manipulation cursor-pointer"
                    title="Opsi lagu & Unduh MP3"
                    aria-label={`Opsi untuk ${track.title}`}
                  >
                    <MoreHorizontal size={16} />
                  </button>

                  {track.duration ? (
                    <span className="text-xs text-white/45 font-mono shrink-0 w-10 text-right tabular-nums">
                      {formatDuration(track.duration)}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <TrackActionsModal
        track={menuTrack}
        isOpen={Boolean(menuTrack)}
        onClose={() => setMenuTrack(null)}
      />
    </div>
  );
}
