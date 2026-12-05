"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { Play, AudioLines } from "lucide-react";
import { TrackCard } from "@/components/track/TrackCard";
import { TrackRow } from "@/components/track/TrackRow";
import { AiDjCard } from "@/components/vibe/AiDjCard";
import { SongRecognizerModal } from "@/components/recognize/SongRecognizerModal";
import { usePlayerStore } from "@/stores/player-store";
import { playTrackDirectly } from "@/player/audio-engine";
import type { Track } from "@/types/music";

interface HomeSections {
  indonesianHits: Track[];
  globalHits: Track[];
  chillHits: Track[];
}

interface HomeClientProps {
  sections: HomeSections;
}

type CategoryTab = "all" | "indonesia" | "global" | "chill";

function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 19) return "Selamat sore";
  return "Selamat malam";
}

export function HomeClient({ sections }: HomeClientProps) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<CategoryTab>("all");
  const [showRecognizer, setShowRecognizer] = useState(false);
  const [generatedVibe, setGeneratedVibe] = useState<{ name: string; tracks: Track[] } | null>(null);
  const { queue: recentQueue, currentTrack, isPlaying } = usePlayerStore();
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(0);

  useEffect(() => {
    setMounted(true);
    if (headerRef.current) {
      setHeaderHeight(headerRef.current.offsetHeight);
    }
    const updateHeight = () => {
      if (headerRef.current) {
        setHeaderHeight(headerRef.current.offsetHeight);
      }
    };
    window.addEventListener("resize", updateHeight);
    return () => window.removeEventListener("resize", updateHeight);
  }, []);

  const indonesianHits = sections.indonesianHits || [];
  const globalHits = sections.globalHits || [];
  const chillHits = sections.chillHits || [];

  const recentlyPlayed = mounted && currentTrack
    ? [currentTrack, ...recentQueue.filter((t) => t.id !== currentTrack.id)].slice(0, 10)
    : mounted
    ? recentQueue.slice(0, 10)
    : [];

  const desktopQuickPicks =
    recentlyPlayed.length >= 4 ? recentlyPlayed.slice(0, 4) : indonesianHits.slice(0, 4);
  const desktopQuickTitle =
    recentlyPlayed.length >= 4 ? "Lanjutkan Memutar" : "Pilihan Cepat Hari Ini";

  const tabs: { id: CategoryTab; label: string }[] = [
    { id: "all", label: "Semua" },
    { id: "indonesia", label: "Indonesia" },
    { id: "global", label: "Internasional" },
    { id: "chill", label: "Akustik" },
  ];

  return (
    <div className="px-4 md:px-7 lg:px-9 pt-0 md:pt-7 pb-6 max-w-4xl md:max-w-7xl mx-auto w-full max-w-full">
      <div
        ref={headerRef}
        className="fixed top-0 left-0 right-0 z-30 bg-[#0c0c0d]/95 backdrop-blur-md border-b border-white/[0.07] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 md:static md:bg-transparent md:backdrop-blur-none md:border-b-0 md:p-0 md:m-0 md:mb-7"
      >
        <div className="max-w-4xl md:max-w-none mx-auto w-full md:flex md:items-end md:justify-between md:gap-6">
          <div className="flex items-center justify-between gap-3 mb-2.5 md:mb-0">
            <div className="min-w-0">
              <h1
                className="text-xl md:text-3xl font-bold tracking-tight truncate"
                style={{ color: "var(--color-text-primary)" }}
                suppressHydrationWarning
              >
                {getGreeting()}
              </h1>
              <p className="hidden md:block text-sm mt-1" style={{ color: "var(--color-text-muted)" }}>
                Lagu dan daftar putar terpopuler hari ini
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowRecognizer(true)}
              className="md:hidden shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.07] border border-white/[0.1] text-[#f4f2ee] text-xs font-semibold active:scale-95 transition-colors touch-manipulation cursor-pointer"
              aria-label="Deteksi lagu yang sedang diputar"
            >
              <AudioLines size={14} className="text-[#42b4ec]" aria-hidden="true" />
              <span>Deteksi</span>
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0 shrink-0">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 md:px-4 py-1.5 md:py-2 rounded-full text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                    isActive
                      ? "bg-[#f4f2ee] text-[#111113]"
                      : "bg-white/[0.06] text-[#b4b1ac] border border-white/[0.07] hover:bg-white/[0.11] hover:text-[#f4f2ee]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div
        className="md:hidden"
        style={{ height: headerHeight > 0 ? `${headerHeight + 10}px` : "104px" }}
        aria-hidden="true"
      />

      {activeTab === "all" && (
        <div className="mb-8 lg:grid lg:grid-cols-12 lg:gap-5 lg:items-stretch">
          <div className="lg:col-span-7">
            <AiDjCard
              className="mb-0 lg:h-full"
              onDjCurated={(name, tracks) => setGeneratedVibe({ name, tracks })}
            />
          </div>

          {desktopQuickPicks.length > 0 && (
            <aside
              aria-label={desktopQuickTitle}
              className="hidden lg:flex lg:col-span-5 flex-col rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 justify-between"
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold tracking-tight text-white">
                  {desktopQuickTitle}
                </h2>
                <span className="text-[11px] font-medium text-sky-400">
                  Klik untuk putar
                </span>
              </div>

              <div className="space-y-2 flex-1 flex flex-col justify-center">
                {desktopQuickPicks.map((track, idx) => {
                  const isActive = currentTrack?.id === track.id;
                  return (
                    <button
                      key={`quick-pick-${track.id}-${idx}`}
                      type="button"
                      onClick={() =>
                        playTrackDirectly(track, {
                          queue: desktopQuickPicks,
                          index: idx,
                        })
                      }
                      className={`group w-full flex items-center gap-3 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                        isActive
                          ? "bg-sky-500/12 border-sky-400/35"
                          : "bg-white/[0.025] border-white/[0.05] hover:bg-white/[0.07] hover:border-sky-400/25"
                      }`}
                    >
                      <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-white/[0.06]">
                        {track.artworkUrl ? (
                          <Image
                            src={track.artworkUrl}
                            alt=""
                            width={44}
                            height={44}
                            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                            unoptimized
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-full h-full bg-white/[0.06]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-semibold truncate ${
                            isActive ? "text-sky-400" : "text-white group-hover:text-sky-200"
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-[11px] text-white/50 truncate mt-0.5">
                          {track.artist}
                        </p>
                      </div>

                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all ${
                          isActive
                            ? "bg-sky-400 text-black shadow-md shadow-sky-500/25"
                            : "bg-white/[0.08] text-white/75 group-hover:bg-sky-400 group-hover:text-black"
                        }`}
                      >
                        {isActive && isPlaying ? (
                          <span className="w-2.5 h-2.5 flex gap-0.5 items-center justify-center">
                            <span className="w-0.5 h-2.5 bg-black rounded-sm" />
                            <span className="w-0.5 h-2.5 bg-black rounded-sm" />
                          </span>
                        ) : (
                          <Play size={13} className="fill-current ml-0.5" aria-hidden="true" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      )}

      {generatedVibe && generatedVibe.tracks.length > 0 && (
        <section className="mb-9 animate-in fade-in duration-300">
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <h2
                className="text-[15px] md:text-lg font-semibold tracking-tight"
                style={{ color: "var(--color-text-primary)" }}
              >
                Sesi DJ: {generatedVibe.name}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--color-text-muted)" }}>
                {generatedVibe.tracks.length} lagu pilihan terkurasi
              </p>
            </div>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 scroll-pl-4 snap-x snap-proximity scrollbar-hide md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-4 md:overflow-visible md:mx-0 md:px-0">
            {generatedVibe.tracks.slice(0, 10).map((track, i) => (
              <TrackCard key={`vibe-${track.id}-${i}`} track={track} queue={generatedVibe.tracks} layout="grid" />
            ))}
          </div>
        </section>
      )}

      {activeTab === "all" && recentlyPlayed.length > 0 && (
        <section className="mb-9" aria-labelledby="recently-played-heading">
          <div className="flex items-center justify-between mb-3.5">
            <h2
              id="recently-played-heading"
              className="text-[15px] md:text-lg font-semibold tracking-tight"
              style={{ color: "var(--color-text-primary)" }}
            >
              Baru Saja Diputar
            </h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 scroll-pl-4 snap-x snap-proximity scrollbar-hide md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-4 md:overflow-visible md:mx-0 md:px-0">
            {recentlyPlayed.slice(0, 5).map((track, i) => (
              <TrackCard key={`recent-${track.id}-${i}`} track={track} queue={recentlyPlayed} layout="grid" />
            ))}
          </div>
        </section>
      )}

      {(activeTab === "all" || activeTab === "indonesia") && indonesianHits.length > 0 && (
        <section className="mb-9" aria-labelledby="indonesia-heading">
          <div className="flex items-center justify-between mb-3.5">
            <h2
              id="indonesia-heading"
              className="text-[15px] md:text-lg font-semibold tracking-tight"
              style={{ color: "var(--color-text-primary)" }}
            >
              Hits Indonesia
            </h2>
            {activeTab === "all" && (
              <button
                type="button"
                onClick={() => setActiveTab("indonesia")}
                className="hidden md:inline text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
              >
                Lihat Semua
              </button>
            )}
          </div>
          {activeTab === "indonesia" ? (
            <div className="space-y-0.5 md:rounded-2xl md:border md:border-white/[0.06] md:bg-white/[0.02] md:p-3">
              {indonesianHits.map((track, i) => (
                <TrackRow
                  key={`indo-row-${track.id}-${i}`}
                  track={track}
                  index={i}
                  queue={indonesianHits}
                />
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 scroll-pl-4 snap-x snap-proximity scrollbar-hide md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-4 md:overflow-visible md:mx-0 md:px-0">
              {indonesianHits.slice(0, 10).map((track, i) => (
                <TrackCard key={`indo-card-${track.id}-${i}`} track={track} queue={indonesianHits} layout="grid" />
              ))}
            </div>
          )}
        </section>
      )}

      {(activeTab === "all" || activeTab === "global") && globalHits.length > 0 && (
        <section className="mb-9" aria-labelledby="global-heading">
          <div className="flex items-center justify-between mb-3.5">
            <h2
              id="global-heading"
              className="text-[15px] md:text-lg font-semibold tracking-tight"
              style={{ color: "var(--color-text-primary)" }}
            >
              Hits Internasional
            </h2>
            {activeTab === "all" && (
              <button
                type="button"
                onClick={() => setActiveTab("global")}
                className="hidden md:inline text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
              >
                Lihat Semua
              </button>
            )}
          </div>
          <div className="space-y-0.5 lg:grid lg:grid-cols-2 lg:gap-x-4 lg:gap-y-1 lg:space-y-0 md:rounded-2xl md:border md:border-white/[0.06] md:bg-white/[0.02] md:p-3">
            {(activeTab === "global" ? globalHits : globalHits.slice(0, 8)).map((track, i) => {
              const currentList = activeTab === "global" ? globalHits : globalHits.slice(0, 8);
              return (
                <TrackRow
                  key={`global-row-${track.id}-${i}`}
                  track={track}
                  index={i}
                  queue={currentList}
                />
              );
            })}
          </div>
        </section>
      )}

      {(activeTab === "all" || activeTab === "chill") && chillHits.length > 0 && (
        <section className="mb-9" aria-labelledby="chill-heading">
          <div className="flex items-center justify-between mb-3.5">
            <h2
              id="chill-heading"
              className="text-[15px] md:text-lg font-semibold tracking-tight"
              style={{ color: "var(--color-text-primary)" }}
            >
              Akustik Pilihan
            </h2>
            {activeTab === "all" && (
              <button
                type="button"
                onClick={() => setActiveTab("chill")}
                className="hidden md:inline text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
              >
                Lihat Semua
              </button>
            )}
          </div>
          {activeTab === "chill" ? (
            <div className="space-y-0.5 md:rounded-2xl md:border md:border-white/[0.06] md:bg-white/[0.02] md:p-3">
              {chillHits.map((track, i) => (
                <TrackRow
                  key={`chill-row-${track.id}-${i}`}
                  track={track}
                  index={i}
                  queue={chillHits}
                />
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 scroll-pl-4 snap-x snap-proximity scrollbar-hide md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-4 md:overflow-visible md:mx-0 md:px-0">
              {chillHits.slice(0, 10).map((track, i) => (
                <TrackCard key={`chill-card-${track.id}-${i}`} track={track} queue={chillHits} layout="grid" />
              ))}
            </div>
          )}
        </section>
      )}

      {indonesianHits.length === 0 && globalHits.length === 0 && chillHits.length === 0 && (
        <div
          className="text-center pt-20"
          style={{ color: "var(--color-text-muted)" }}
        >
          <p className="text-sm">Mencari lagu untuk memulai...</p>
        </div>
      )}

      <SongRecognizerModal
        open={showRecognizer}
        onClose={() => setShowRecognizer(false)}
      />
    </div>
  );
}
