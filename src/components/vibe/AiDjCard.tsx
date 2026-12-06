"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import {
  Sparkles,
  Play,
  Loader2,
  Disc3,
  SlidersHorizontal,
  Coffee,
  HeartCrack,
  Car,
  Zap,
  CloudRain,
  Headphones,
  RotateCw,
} from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { usePlaylistStore } from "@/stores/playlist-store";
import { useOfflineStorage } from "@/hooks/useOfflineStorage";
import { playTrackDirectly } from "@/player/audio-engine";
import {
  buildDjTasteSeeds,
  TASTE_PROFILE_EVENT,
  type DjTasteSeeds,
} from "@/services/taste-profile";
import type { Track } from "@/types/music";

interface AiDjSession {
  title: string;
  subtitle: string;
  timeLabel: string;
  pitch: string;
  prompt: string;
  djNote: string;
}

function getContextualDjSession(): AiDjSession {
  const h = new Date().getHours();

  if (h >= 0 && h < 5) {
    return {
      title: "Sesi Dini Hari",
      subtitle: "Midnight Serenity",
      timeLabel: "dini hari",
      pitch: "Suasana tengah malam yang tenang dengan petikan akustik dan lofi lembut.",
      prompt: "Lofi akustik tengah malam santai tidur",
      djNote: "Kurasi mengutamakan tempo tenang yang nyaman didengar larut malam.",
    };
  } else if (h >= 5 && h < 11) {
    return {
      title: "Sesi Pagi Ceria",
      subtitle: "Morning Boost",
      timeLabel: "pagi hari",
      pitch: "Awali harimu dengan melodi segar penambah mood sebelum mulai beraktivitas.",
      prompt: "Lagu pagi ceria pop akustik semangat",
      djNote: "Melodi bernada cerah dan segar untuk memulai aktivitas pagi.",
    };
  } else if (h >= 11 && h < 15) {
    return {
      title: "Sesi Siang Produktif",
      subtitle: "Focus & Flow",
      timeLabel: "siang hari",
      pitch: "Ritme dinamis dan beat teratur untuk menjaga fokus dan anti-ngantuk.",
      prompt: "Focus work beats produktif instrumental upbeat",
      djNote: "Ritme stabil untuk menjaga konsentrasi saat kerja atau belajar.",
    };
  } else if (h >= 15 && h < 19) {
    return {
      title: "Sesi Senja Syahdu",
      subtitle: "Sunset Chill",
      timeLabel: "senja",
      pitch: "Waktu bersantai menjelang malam dengan alunan musik indie dan akustik hangat.",
      prompt: "Lagu indie senja santai akustik",
      djNote: "Petikan gitar hangat dan vokal santai untuk menemani perjalanan pulang.",
    };
  } else {
    return {
      title: "Sesi Malam Relaksasi",
      subtitle: "Late Night Wind Down",
      timeLabel: "malam hari",
      pitch: "Malam yang hangat dengan kurasi lagu pilihan untuk melepas lelah.",
      prompt: "Lagu santai malam akustik hangat",
      djNote: "Aransemen bernuansa hangat untuk bersantai setelah seharian beraktivitas.",
    };
  }
}

function formatArtistNames(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

const DJ_PRESETS = [
  {
    label: "Fokus / Kerja",
    prompt: "Lagu fokus kerja produktif deep focus",
    icon: Headphones,
    note: "Alunan tempo stabil untuk menjaga alur konsentrasi maksimal.",
  },
  {
    label: "Lofi Santai",
    prompt: "Lofi ngopi santai",
    icon: Coffee,
    note: "Beats lofi hangat yang santai di telinga.",
  },
  {
    label: "Nostalgia Galau",
    prompt: "Lagu nostalgia galau 2000an indonesia",
    icon: HeartCrack,
    note: "Koleksi lagu penuh memori dengan lirik mendalam.",
  },
  {
    label: "Night Drive",
    prompt: "Night drive santai city pop synth",
    icon: Car,
    note: "Bassline dinamis untuk menemani perjalanan malam.",
  },
  {
    label: "Energy Workout",
    prompt: "Workout motivation upbeat gym edm",
    icon: Zap,
    note: "Beat bertenaga untuk memompa semangat olahraga.",
  },
  {
    label: "Hujan Syahdu",
    prompt: "Lagu syahdu suasana hujan akustik",
    icon: CloudRain,
    note: "Suasana syahdu menenangkan untuk menemani cuaca hujan.",
  },
];

interface AiDjCardProps {
  onDjCurated?: (vibeName: string, tracks: Track[]) => void;
  className?: string;
}

export function AiDjCard({ onDjCurated, className }: AiDjCardProps) {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const playlists = usePlaylistStore((s) => s.playlists);
  const likedTracks = usePlaylistStore((s) => s.likedTracks);
  const { offlineTracks } = useOfflineStorage();

  const [session, setSession] = useState<AiDjSession | null>(null);
  const [tastePreview, setTastePreview] = useState<DjTasteSeeds | null>(null);
  const [tasteTick, setTasteTick] = useState(0);
  const [showMoodConsole, setShowMoodConsole] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeVibeLabel, setActiveVibeLabel] = useState<string | null>(null);
  const [activeDjNote, setActiveDjNote] = useState<string | null>(null);

  const playlistTracks = useMemo(
    () => playlists.flatMap((pl) => pl.tracks),
    [playlists]
  );
  const offlineTrackItems = useMemo(
    () => offlineTracks.map((item) => item.track),
    [offlineTracks]
  );

  useEffect(() => {
    setSession(getContextualDjSession());
  }, []);

  useEffect(() => {
    const handleTasteUpdate = () => setTasteTick((t) => t + 1);
    window.addEventListener(TASTE_PROFILE_EVENT, handleTasteUpdate);
    return () => window.removeEventListener(TASTE_PROFILE_EVENT, handleTasteUpdate);
  }, []);

  useEffect(() => {
    setTastePreview(
      buildDjTasteSeeds({
        likedTracks,
        playlistTracks,
        offlineTracks: offlineTrackItems,
        currentTrackId: currentTrack?.id ?? null,
        randomize: false,
      })
    );
  }, [likedTracks, playlistTracks, offlineTrackItems, currentTrack?.id, tasteTick]);

  const runDjCurator = useCallback(
    async (
      prompt: string,
      label: string,
      note?: string,
      mode: "auto" | "mood" = "mood"
    ) => {
      if (loading) return;
      setLoading(true);
      setActiveVibeLabel(label);
      setActiveDjNote(
        note || session?.djNote || "Meracik setlist sesuai selera dan suasanamu..."
      );

      try {
        const seeds = buildDjTasteSeeds({
          likedTracks,
          playlistTracks,
          offlineTracks: offlineTrackItems,
          currentTrackId: currentTrack?.id ?? null,
          randomize: true,
        });

        const params = new URLSearchParams({
          prompt,
          mode,
        });
        if (seeds.seedTrackIds.length > 0) {
          params.set("seedTracks", seeds.seedTrackIds.join(","));
        }
        if (seeds.seedArtists.length > 0) {
          params.set("seedArtists", seeds.seedArtists.join(","));
        }
        if (seeds.avoidTrackIds.length > 0) {
          params.set("avoid", seeds.avoidTrackIds.join(","));
        }

        const res = await fetch(`/api/vibe?${params.toString()}`);
        if (!res.ok) throw new Error("Gagal mengurasi sesi DJ");
        const data = await res.json();

        if (data.tracks && data.tracks.length > 0) {
          const usedArtists: string[] = Array.isArray(data.seedArtistsUsed)
            ? data.seedArtistsUsed
            : [];
          const artistsLabel = formatArtistNames(usedArtists);

          if (data.personalized && artistsLabel) {
            if (mode === "auto") {
              setActiveDjNote(
                `Diracik khusus dari seleramu (${artistsLabel}) dengan kombinasi lagu terkait, artis favorit, dan suasana ${session?.timeLabel || "saat ini"}.`
              );
            } else {
              setActiveDjNote(
                `${note || "Kurasi khusus pilihanmu."} Dipadukan dengan seleramu (${artistsLabel}).`
              );
            }
          } else if (data.personalized) {
            setActiveDjNote(
              `Diracik dari riwayat dengar dan perpustakaanmu, dipadukan dengan suasana ${session?.timeLabel || "pilihanmu"}.`
            );
          }

          const firstTrack = data.tracks[0];
          playTrackDirectly(firstTrack, {
            queue: data.tracks,
            index: 0,
          });

          if (onDjCurated) {
            onDjCurated(label, data.tracks);
          }
        }
      } catch (err) {
        console.warn("[AiDjCard] Gagal memutar sesi:", err);
      } finally {
        setLoading(false);
      }
    },
    [loading, session, playlistTracks, offlineTrackItems, currentTrack?.id, onDjCurated]
  );

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customInput.trim()) return;
    runDjCurator(
      customInput.trim(),
      customInput.trim(),
      "Kurasi khusus berdasarkan permintaan suasanamu.",
      "mood"
    );
    setShowMoodConsole(false);
  };

  const defaultPitch = useMemo(() => {
    if (!session) return "Memuat rekomendasi lagu untukmu...";
    if (tastePreview?.hasPersonalData) {
      if (tastePreview.topArtistLabels.length > 0) {
        return `Diracik sesuai seleramu (${formatArtistNames(tastePreview.topArtistLabels)}) dan dipadukan dengan suasana ${session.timeLabel}.`;
      }
      return `Diracik dari riwayat dengar dan perpustakaanmu untuk menemani suasana ${session.timeLabel}.`;
    }
    return `${session.pitch} Putar atau simpan beberapa lagu biar racikan DJ makin sesuai seleramu.`;
  }, [session, tastePreview]);

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border p-5 md:p-6 mb-8 transition-colors flex flex-col justify-between ${className || ""}`}
      style={{
        background:
          "linear-gradient(150deg, #1b1d21 0%, #161618 55%, #131315 100%)",
        borderColor: "rgba(255, 255, 255, 0.08)",
      }}
    >
      <div>
        <div className="relative z-10 flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative flex items-center justify-center w-9 h-9 rounded-xl bg-white/[0.06] border border-white/[0.08] shrink-0">
              <Disc3 size={18} className="text-[#42b4ec]" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-[#f4f2ee] whitespace-nowrap">
                  Cloudio AI DJ
                </h2>
                {tastePreview?.hasPersonalData && (
                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.07] text-[#a6a39e] border border-white/[0.08] whitespace-nowrap">
                    Personal Mix
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#8d8a85] truncate">
                {session?.subtitle || "Smart Mood Curator"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowMoodConsole(!showMoodConsole)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer touch-manipulation active:scale-95 ${
              showMoodConsole
                ? "bg-[#f4f2ee] text-[#111113] font-semibold"
                : "bg-white/[0.06] text-white/75 border border-white/[0.08] hover:text-white hover:bg-white/[0.11]"
            }`}
            aria-label="Atur suasana atau request mood"
          >
            <SlidersHorizontal size={13} />
            <span>Ganti Mood</span>
          </button>
        </div>

        <div className="relative z-10 mb-5">
          <h3 className="text-lg md:text-2xl font-bold tracking-tight text-[#f4f2ee] mb-1.5">
            {activeVibeLabel ? `Vibe Aktif: ${activeVibeLabel}` : session?.title || "Sesi Khusus Kamu"}
          </h3>
          <p className="text-xs md:text-sm text-[#a6a39e] leading-relaxed max-w-xl">
            {activeDjNote || defaultPitch}
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (session) {
                runDjCurator(session.prompt, session.title, session.djNote, "auto");
              }
            }}
            disabled={loading}
            className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] text-[#090b0e] font-semibold text-xs md:text-sm active:scale-95 transition-colors cursor-pointer touch-manipulation disabled:opacity-50"
          >
            {loading ? (
              <Loader2 size={16} className="animate-spin text-black" />
            ) : (
              <Play size={16} className="fill-black text-black" />
            )}
            <span>{loading ? "Meracik Setlist..." : "Putar Racikan DJ Sekarang"}</span>
          </button>

          {activeVibeLabel && (
            <button
              type="button"
              onClick={() => {
                const otherPresets = DJ_PRESETS.filter((p) => p.label !== activeVibeLabel);
                const randomPreset = otherPresets[Math.floor(Math.random() * otherPresets.length)];
                runDjCurator(randomPreset.prompt, randomPreset.label, randomPreset.note, "mood");
              }}
              disabled={loading}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-white/[0.06] text-white/80 border border-white/10 hover:bg-white/[0.12] hover:text-white text-xs font-medium transition-all cursor-pointer touch-manipulation active:scale-95"
            >
              <RotateCw size={13} className={loading ? "animate-spin" : ""} />
              <span>Ganti Vibe Acak</span>
            </button>
          )}
        </div>
      </div>

      {!showMoodConsole && (
        <div className="relative z-10 hidden md:flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-white/[0.08]">
          {DJ_PRESETS.slice(0, 4).map((preset) => {
            const Icon = preset.icon;
            const isSelected = activeVibeLabel === preset.label;
            return (
              <button
                key={`quick-${preset.label}`}
                type="button"
                onClick={() => runDjCurator(preset.prompt, preset.label, preset.note, "mood")}
                disabled={loading}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer active:scale-95 ${
                  isSelected
                    ? "bg-[#f4f2ee] text-[#111113] font-semibold"
                    : "bg-white/[0.05] text-[#c2bfba] border border-white/[0.07] hover:bg-white/[0.1] hover:text-white"
                }`}
              >
                <Icon size={13} className={isSelected ? "text-[#111113]" : "text-[#8d8a85]"} />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {showMoodConsole && (
        <div className="relative z-10 mt-5 pt-5 border-t border-white/10 animate-in fade-in slide-in-from-top-2 duration-200">
          <p className="text-xs font-semibold text-white/80 mb-2.5 flex items-center gap-1.5">
            <Sparkles size={13} className="text-sky-400" />
            <span>Pilih Suasana Cepat:</span>
          </p>

          <div className="flex flex-wrap gap-2 mb-4">
            {DJ_PRESETS.map((preset) => {
              const Icon = preset.icon;
              const isSelected = activeVibeLabel === preset.label;
              return (
                <button
                  key={preset.label}
                  onClick={() => {
                    runDjCurator(preset.prompt, preset.label, preset.note, "mood");
                    setShowMoodConsole(false);
                  }}
                  disabled={loading}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer touch-manipulation active:scale-95 ${
                    isSelected
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/50 shadow-sm"
                      : "bg-white/5 text-white/70 border border-white/10 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon size={13} className={isSelected ? "text-sky-400" : "text-white/50"} />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleCustomSubmit} className="flex gap-2">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Ceritakan ke DJ lagi pengen ngerasain apa..."
              className="flex-1 px-3.5 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-white/40 focus:outline-none focus:border-sky-400/50 transition-colors"
            />
            <button
              type="submit"
              disabled={loading || !customInput.trim()}
              className="px-4 py-2 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/40 text-xs font-medium hover:bg-sky-500/30 transition-all cursor-pointer disabled:opacity-40 shrink-0"
            >
              Racikkan
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
