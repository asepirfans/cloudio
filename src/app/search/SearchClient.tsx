"use client";

import { useRef, useState, useEffect, useCallback, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Search,
  X,
  Loader2,
  Clock,
  Trash2,
  Play,
  Mic2,
  Disc,
  AudioLines,
  Link2,
  ListPlus,
  Check,
  RotateCw,
  AlertCircle,
} from "lucide-react";
import { useSearch } from "@/features/search/useSearch";
import { TrackRow } from "@/components/track/TrackRow";
import { ArtistCard } from "@/components/artist/ArtistCard";
import { AlbumCard } from "@/components/album/AlbumCard";
import { SongRecognizerModal } from "@/components/recognize/SongRecognizerModal";
import { playTrackDirectly } from "@/player/audio-engine";
import { usePlayerStore } from "@/stores/player-store";
import { recordTrackAffinity } from "@/services/taste-profile";
import {
  extractRecognizableSocialUrl,
  getSocialPlatformLabel,
} from "@/services/social-url";
import type { Track, Artist, Album } from "@/types/music";

const LEGACY_SEARCH_HISTORY_KEY = "cloudbeats_search_history";
const SEARCH_HISTORY_KEY = "cloudbeats_search_history_v2";
const MAX_HISTORY_ITEMS = 12;

type SearchHistoryItem =
  | { type: "track"; track: Track }
  | { type: "artist"; artist: Artist }
  | { type: "album"; album: Album };

function getHistoryItemKey(item: SearchHistoryItem): string {
  if (item.type === "track") return `track:${item.track.id}`;
  if (item.type === "artist") return `artist:${item.artist.id}`;
  return `album:${item.album.id}`;
}

function isValidHistoryItem(raw: unknown): raw is SearchHistoryItem {
  if (!raw || typeof raw !== "object") return false;
  const item = raw as Record<string, unknown>;
  if (item.type === "track") {
    const t = item.track as Record<string, unknown> | undefined;
    return Boolean(t && typeof t.id === "string" && typeof t.title === "string" && typeof t.artist === "string");
  }
  if (item.type === "artist") {
    const a = item.artist as Record<string, unknown> | undefined;
    return Boolean(a && typeof a.id === "string" && typeof a.name === "string");
  }
  if (item.type === "album") {
    const a = item.album as Record<string, unknown> | undefined;
    return Boolean(a && typeof a.id === "string" && typeof a.title === "string");
  }
  return false;
}

interface LinkRecognitionState {
  status: "idle" | "loading" | "matched" | "no_match" | "error";
  platform: string;
  source?: "shazam" | "metadata" | null;
  recognized?: {
    title: string;
    artist: string;
    album?: string;
    artworkUrl?: string;
  } | null;
  track?: Track | null;
  alternatives?: Track[];
  error?: string | null;
}

export function SearchClient() {
  const { query, setQuery, results, loading, error } = useSearch();
  const { currentTrack, isPlaying, playNext, showQueueToast } = usePlayerStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [showRecognizer, setShowRecognizer] = useState(false);
  const [linkResult, setLinkResult] = useState<LinkRecognitionState>({
    status: "idle",
    platform: "tiktok",
  });
  const [linkRetryNonce, setLinkRetryNonce] = useState(0);
  const [justQueuedLink, setJustQueuedLink] = useState(false);

  const detectedSocial = useMemo(() => extractRecognizableSocialUrl(query), [query]);

  useEffect(() => {
    if (!detectedSocial) {
      setLinkResult({ status: "idle", platform: "tiktok" });
      return;
    }

    const controller = new AbortController();
    setLinkResult({ status: "loading", platform: detectedSocial.platform });
    setJustQueuedLink(false);

    fetch("/api/recognize-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: detectedSocial.url }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Gagal mendeteksi lagu dari link tersebut.");
        }
        if (controller.signal.aborted) return;

        if (data.matched && data.recognized) {
          setLinkResult({
            status: "matched",
            platform: data.platform || detectedSocial.platform,
            source: data.source || null,
            recognized: data.recognized,
            track: data.track || null,
            alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
          });
        } else {
          setLinkResult({
            status: "no_match",
            platform: data.platform || detectedSocial.platform,
          });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLinkResult({
          status: "error",
          platform: detectedSocial.platform,
          error:
            err instanceof Error && err.message
              ? err.message
              : "Gagal memproses link. Pastikan videonya publik lalu coba lagi.",
        });
      });

    return () => controller.abort();
  }, [detectedSocial?.url, detectedSocial?.platform, linkRetryNonce]);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_SEARCH_HISTORY_KEY);
      const stored = localStorage.getItem(SEARCH_HISTORY_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setHistory(parsed.filter(isValidHistoryItem).slice(0, MAX_HISTORY_ITEMS));
        }
      }
    } catch {}
  }, []);

  const saveItemToHistory = useCallback((item: SearchHistoryItem) => {
    const key = getHistoryItemKey(item);
    setHistory((prev) => {
      const filtered = prev.filter((existing) => getHistoryItemKey(existing) !== key);
      const next = [item, ...filtered].slice(0, MAX_HISTORY_ITEMS);
      try {
        localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const handleSelectTrack = useCallback(
    (track: Track) => {
      saveItemToHistory({ type: "track", track });
      recordTrackAffinity(track, 2.5);
    },
    [saveItemToHistory]
  );

  const handleSelectArtist = useCallback(
    (artist: Artist) => {
      saveItemToHistory({ type: "artist", artist });
    },
    [saveItemToHistory]
  );

  const handleSelectAlbum = useCallback(
    (album: Album) => {
      saveItemToHistory({ type: "album", album });
    },
    [saveItemToHistory]
  );

  const removeFromHistory = useCallback((key: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    setHistory((prev) => {
      const next = prev.filter((item) => getHistoryItemKey(item) !== key);
      try {
        localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const clearAllHistory = useCallback(() => {
    setHistory([]);
    try {
      localStorage.removeItem(SEARCH_HISTORY_KEY);
    } catch {}
  }, []);

  const hasArtists = Boolean(results.artists && results.artists.length > 0);
  const hasTracks = Boolean(results.tracks && results.tracks.length > 0);
  const hasAlbums = Boolean(results.albums && results.albums.length > 0);
  const hasResults = hasTracks || hasArtists || hasAlbums;
  const isEmpty = !detectedSocial && query.trim().length > 0 && !loading && !hasResults && !error;

  const isArtistDirectMatch = Boolean(results.isArtistMatch && hasArtists);

  return (
    <div className="w-full max-w-2xl md:max-w-6xl mx-auto px-4 md:px-8 pt-[max(1rem,env(safe-area-inset-top))] md:pt-7 pb-4 overflow-x-hidden">
      <div className="mb-5 md:mb-6">
        <h1
          className="text-2xl md:text-3xl font-bold tracking-tight"
          style={{ color: "var(--color-text-primary)" }}
        >
          Pencarian
        </h1>
        <p className="hidden md:block text-sm mt-1" style={{ color: "var(--color-text-muted)" }}>
          Temukan lagu, artis, lirik, atau tempel link TikTok / IG Reels untuk mendeteksi lagunya
        </p>
      </div>

      <div className="flex items-center gap-2.5 mb-6 md:mb-8 md:max-w-2xl">
        <div
          className="relative flex-1 flex items-center rounded-xl md:rounded-2xl border focus-within:border-sky-400/55 focus-within:ring-2 focus-within:ring-sky-400/15 transition-all"
          style={{
            backgroundColor: "var(--color-elevated)",
            borderColor: "var(--color-border)",
          }}
        >
          <Search
            size={18}
            className="absolute left-3.5 shrink-0 text-sky-400/80"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            placeholder="Cari lagu, artis, atau tempel link TikTok..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full py-3 md:py-3.5 pl-10 md:pl-11 pr-10 bg-transparent text-sm md:text-[15px] outline-none"
            style={{ color: "var(--color-text-primary)" }}
            aria-label="Cari musik atau tempel link TikTok"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={500}
          />
          {query && (
            <button
              onClick={() => { setQuery(""); inputRef.current?.focus(); }}
              className="absolute right-3 touch-target rounded-lg transition-fast"
              style={{ color: "var(--color-text-muted)" }}
              aria-label="Hapus pencarian"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowRecognizer(true)}
          className="shrink-0 flex items-center gap-2 px-3.5 md:px-4 py-3 md:py-3.5 rounded-xl md:rounded-2xl bg-[#1b1b1e] hover:bg-[#232327] border border-white/[0.09] text-[#f4f2ee] text-xs md:text-sm font-semibold transition-colors active:scale-95 cursor-pointer touch-manipulation"
          aria-label="Deteksi lagu yang sedang diputar di sekitarmu"
          title="Deteksi Lagu (ala Shazam)"
        >
          <AudioLines size={18} className="text-[#42b4ec] shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Deteksi Lagu</span>
        </button>
      </div>

      <SongRecognizerModal
        open={showRecognizer}
        onClose={() => setShowRecognizer(false)}
      />

      {detectedSocial && (
        <section
          aria-live="polite"
          className="mb-8 animate-in fade-in duration-200"
        >
          {linkResult.status === "loading" && (
            <div className="rounded-2xl border border-white/[0.09] bg-[#18181b] p-6 flex flex-col sm:flex-row items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0 relative">
                <Loader2 size={24} className="animate-spin text-[#42b4ec]" />
              </div>
              <div className="text-center sm:text-left min-w-0 flex-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/[0.09] text-[#d6d3ce] text-[11px] font-semibold mb-1.5">
                  <Link2 size={12} className="text-[#42b4ec]" />
                  <span>Link {getSocialPlatformLabel(linkResult.platform)} Terdeteksi</span>
                </div>
                <p className="text-sm md:text-base font-semibold text-[#f4f2ee]">
                  Mendeteksi lagu dari {getSocialPlatformLabel(linkResult.platform)}...
                </p>
                <p className="text-xs text-[#a6a39e] mt-0.5">
                  Mengekstrak audio dan mencocokkan sidik suara lagu aslinya
                </p>
              </div>
            </div>
          )}

          {linkResult.status === "matched" && linkResult.recognized && (
            <div className="space-y-5">
              <div className="relative overflow-hidden rounded-2xl md:rounded-3xl border border-white/[0.09] bg-[#18181b] p-5 md:p-6 shadow-xl shadow-black/40">
                {(linkResult.track?.artworkUrl || linkResult.recognized.artworkUrl) && (
                  <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full overflow-hidden opacity-20 blur-3xl pointer-events-none" aria-hidden="true">
                    <Image
                      src={linkResult.track?.artworkUrl || linkResult.recognized.artworkUrl || ""}
                      alt=""
                      width={224}
                      height={224}
                      className="w-full h-full object-cover"
                      unoptimized
                      referrerPolicy="no-referrer"
                    />
                  </div>
                )}

                <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-end gap-5">
                  <div className="w-36 h-36 sm:w-40 sm:h-40 rounded-2xl overflow-hidden shadow-2xl border border-white/15 ring-1 ring-sky-400/20 bg-white/5 shrink-0">
                    {linkResult.track?.artworkUrl || linkResult.recognized.artworkUrl ? (
                      <Image
                        src={linkResult.track?.artworkUrl || linkResult.recognized.artworkUrl || ""}
                        alt={linkResult.recognized.title}
                        width={160}
                        height={160}
                        className="w-full h-full object-cover"
                        unoptimized
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white/25">
                        <Disc size={44} />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 text-center sm:text-left w-full">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-300 text-[11px] font-semibold">
                        <Check size={12} strokeWidth={2.8} />
                        <span>Lagu dari {getSocialPlatformLabel(linkResult.platform)}</span>
                      </span>
                      {linkResult.source === "shazam" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-white/65 text-[10px] font-medium">
                          <AudioLines size={11} className="text-sky-400" />
                          <span>Sidik Suara Cocok</span>
                        </span>
                      )}
                    </div>

                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white line-clamp-2">
                      {linkResult.recognized.title}
                    </h2>
                    <p className="text-sm sm:text-base font-medium text-sky-300/90 mt-1 truncate">
                      {linkResult.recognized.artist}
                    </p>
                    {linkResult.recognized.album && (
                      <p className="text-xs text-white/45 mt-0.5 truncate">
                        {linkResult.recognized.album}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 mt-5">
                      {linkResult.track ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const tr = linkResult.track!;
                              handleSelectTrack(tr);
                              playTrackDirectly(tr, { useSmartQueue: true });
                              showQueueToast("Memutar lagu terdeteksi", tr.title);
                            }}
                            className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-sky-400 hover:bg-sky-300 text-black font-semibold text-xs md:text-sm shadow-lg shadow-sky-500/25 active:scale-95 transition-all cursor-pointer"
                          >
                            <Play size={15} className="fill-black" />
                            <span>Putar Sekarang</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const tr = linkResult.track!;
                              recordTrackAffinity(tr, 2.5);
                              if (!currentTrack) {
                                playTrackDirectly(tr, { useSmartQueue: true });
                                showQueueToast("Lagu mulai diputar", tr.title);
                              } else {
                                playNext(tr);
                                showQueueToast("Ditambahkan ke antrean berikutnya", tr.title);
                              }
                              setJustQueuedLink(true);
                              setTimeout(() => setJustQueuedLink(false), 2000);
                            }}
                            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
                              justQueuedLink
                                ? "bg-sky-500/20 border-sky-400/40 text-sky-300"
                                : "bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-white"
                            }`}
                          >
                            {justQueuedLink ? <Check size={14} /> : <ListPlus size={15} />}
                            <span>{justQueuedLink ? "Masuk Antrean" : "Tambah Antrean"}</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setQuery(`${linkResult.recognized!.title} ${linkResult.recognized!.artist}`.trim())
                          }
                          className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-sky-400 hover:bg-sky-300 text-black font-semibold text-xs md:text-sm shadow-lg shadow-sky-500/25 active:scale-95 transition-all cursor-pointer"
                        >
                          <Search size={15} />
                          <span>Cari Judul Ini</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {linkResult.alternatives && linkResult.alternatives.length > 0 && (
                <div>
                  <h3 className="text-xs uppercase tracking-wider font-semibold text-white/45 mb-2.5 px-1">
                    Hasil Terkait di Katalog
                  </h3>
                  <div className="space-y-0.5 md:rounded-2xl md:border md:border-white/[0.06] md:bg-white/[0.02] md:p-2.5">
                    {linkResult.alternatives.map((alt, idx) => (
                      <TrackRow
                        key={`link-alt-${alt.id}-${idx}`}
                        track={alt}
                        index={idx}
                        useSmartQueue
                        onSelect={handleSelectTrack}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {(linkResult.status === "no_match" || linkResult.status === "error") && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center max-w-xl">
              <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-sky-400/80 mx-auto mb-3">
                {linkResult.status === "error" ? <AlertCircle size={22} /> : <Link2 size={22} />}
              </div>
              <p className="text-sm font-semibold text-white">
                {linkResult.status === "error"
                  ? "Gagal Memproses Link"
                  : "Lagu dari Video Belum Dikenali"}
              </p>
              <p className="text-xs text-white/55 mt-1.5 max-w-sm mx-auto">
                {linkResult.status === "error"
                  ? linkResult.error
                  : "Audio pada video ini mungkin suara percakapan, remix pribadi, atau terlalu singkat."}
              </p>
              <div className="flex items-center justify-center gap-2.5 mt-4">
                <button
                  type="button"
                  onClick={() => setLinkRetryNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-sky-400 hover:bg-sky-300 text-black text-xs font-semibold transition-all cursor-pointer active:scale-95"
                >
                  <RotateCw size={13} />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/80 text-xs font-medium transition-all cursor-pointer"
                >
                  Hapus Link
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {loading && (
        <div className="flex justify-center py-12" aria-live="polite" aria-label="Mencari...">
          <Loader2
            size={22}
            className="animate-spin"
            style={{ color: "var(--color-text-muted)" }}
          />
        </div>
      )}

      {error && !loading && (
        <div
          className="text-center py-12 text-sm"
          style={{ color: "var(--color-error)" }}
          role="alert"
        >
          {error}
        </div>
      )}

      {isEmpty && (
        <div
          className="text-center py-12 text-sm"
          style={{ color: "var(--color-text-muted)" }}
          aria-live="polite"
        >
          Tidak ada hasil untuk &ldquo;{query}&rdquo;
        </div>
      )}

      {!loading && hasResults && (
        <div aria-live="polite" className="space-y-6 md:space-y-8">
          <div className={isArtistDirectMatch && hasArtists && hasTracks ? "lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start space-y-6 lg:space-y-0" : "space-y-6"}>
            {isArtistDirectMatch && hasArtists && (
              <section aria-labelledby="featured-artist-heading" className={hasTracks ? "lg:col-span-5" : ""}>
                <h2
                  id="featured-artist-heading"
                  className="text-xs uppercase tracking-wider font-semibold mb-2.5 px-1 text-white/45"
                >
                  Profil Artis
                </h2>
                <ArtistCard artist={results.artists[0]} featured onSelect={handleSelectArtist} />
              </section>
            )}

            {hasTracks && (
              <section aria-labelledby="tracks-heading" className={isArtistDirectMatch && hasArtists ? "lg:col-span-7" : ""}>
                <div className="flex items-center justify-between mb-2.5 px-1">
                  <h2
                    id="tracks-heading"
                    className="text-xs uppercase tracking-wider font-semibold text-white/45"
                  >
                    Lagu
                  </h2>
                  <span className="text-xs text-white/40 font-mono">
                    {results.tracks.length} lagu
                  </span>
                </div>
                <div className="space-y-0.5 md:rounded-2xl md:border md:border-white/[0.06] md:bg-white/[0.02] md:p-2.5">
                  {results.tracks.map((track, i) => (
                    <TrackRow
                      key={`${track.id}-${i}`}
                      track={track}
                      index={i}
                      useSmartQueue
                      onSelect={handleSelectTrack}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>

          {!isArtistDirectMatch && hasArtists && (
            <section aria-labelledby="related-artists-heading" className="mb-6">
              <div className="flex items-center justify-between mb-3 px-1">
                <h2
                  id="related-artists-heading"
                  className="text-xs uppercase tracking-wider font-semibold text-white/40"
                >
                  Artis Terkait
                </h2>
              </div>
              <div className="flex gap-4 overflow-x-auto pb-3 -mx-4 px-4 scrollbar-hide">
                {results.artists.slice(0, 5).map((artist, i) => (
                  <ArtistCard
                    key={`search-artist-${artist.id}-${i}`}
                    artist={artist}
                    onSelect={handleSelectArtist}
                  />
                ))}
              </div>
            </section>
          )}

          {hasAlbums && results.albums && (
            <section aria-labelledby="albums-heading" className="mb-6">
              <div className="flex items-center justify-between mb-3 px-1">
                <h2
                  id="albums-heading"
                  className="text-xs uppercase tracking-wider font-semibold text-white/40"
                >
                  Album
                </h2>
                <span className="text-xs text-white/40 font-mono">
                  {results.albums.length} album
                </span>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-3 -mx-4 px-4 scrollbar-hide">
                {results.albums.map((album, i) => (
                  <AlbumCard
                    key={`search-album-${album.id}-${i}`}
                    album={album}
                    onSelect={handleSelectAlbum}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {!query && history.length > 0 && (
        <section aria-labelledby="search-history-heading" className="py-2">
          <div className="flex items-center justify-between mb-3 px-1">
            <div className="flex items-center gap-2">
              <Clock size={15} className="text-white/40" />
              <h2
                id="search-history-heading"
                className="text-xs font-semibold uppercase tracking-wider text-white/50"
              >
                Pencarian Terakhir
              </h2>
            </div>
            <button
              type="button"
              onClick={clearAllHistory}
              className="text-xs text-white/40 hover:text-red-400 transition-fast flex items-center gap-1 cursor-pointer py-1 px-2 rounded-lg hover:bg-white/5"
            >
              <Trash2 size={13} />
              <span>Hapus Semua</span>
            </button>
          </div>

          <div className="space-y-1 md:grid md:grid-cols-2 md:gap-2.5 md:space-y-0">
            {history.map((item) => {
              const key = getHistoryItemKey(item);

              if (item.type === "track") {
                const { track } = item;
                const isActive = currentTrack?.id === track.id;
                return (
                  <div
                    key={key}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      handleSelectTrack(track);
                      playTrackDirectly(track, { useSmartQueue: true });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectTrack(track);
                        playTrackDirectly(track, { useSmartQueue: true });
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-white/5 border border-transparent hover:border-white/10 transition-fast cursor-pointer group select-none"
                    aria-label={`Putar ${track.title} oleh ${track.artist}`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-md overflow-hidden shrink-0 relative bg-white/5">
                        {track.artworkUrl ? (
                          <Image
                            src={track.artworkUrl}
                            alt=""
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
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-fast flex items-center justify-center">
                          <Play size={14} className="text-white ml-0.5" aria-hidden="true" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-sm font-medium truncate"
                          style={{
                            color: isActive
                              ? "var(--color-accent)"
                              : "var(--color-text-primary)",
                          }}
                        >
                          {isActive && isPlaying ? "▶ " : ""}
                          {track.title}
                        </p>
                        <p
                          className="text-xs truncate mt-0.5"
                          style={{ color: "var(--color-text-secondary)" }}
                        >
                          Lagu &bull; {track.artist}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => removeFromHistory(key, e)}
                      className="p-2 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-fast shrink-0 opacity-70 group-hover:opacity-100 cursor-pointer"
                      aria-label={`Hapus ${track.title} dari riwayat`}
                    >
                      <X size={15} />
                    </button>
                  </div>
                );
              }

              if (item.type === "artist") {
                const { artist } = item;
                return (
                  <div
                    key={key}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-white/5 border border-transparent hover:border-white/10 transition-fast group select-none"
                  >
                    <Link
                      href={`/artist/${encodeURIComponent(artist.id)}`}
                      onClick={() => handleSelectArtist(artist)}
                      className="flex items-center gap-3 min-w-0 flex-1"
                    >
                      <div className="w-11 h-11 rounded-full overflow-hidden shrink-0 bg-neutral-900 border border-white/10 flex items-center justify-center">
                        {artist.artworkUrl ? (
                          <Image
                            src={artist.artworkUrl}
                            alt=""
                            width={44}
                            height={44}
                            className="w-full h-full object-cover"
                            unoptimized
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <Mic2 size={18} className="text-white/40" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-sm font-medium truncate group-hover:text-sky-400 transition-colors"
                          style={{ color: "var(--color-text-primary)" }}
                        >
                          {artist.name}
                        </p>
                        <p
                          className="text-xs truncate mt-0.5"
                          style={{ color: "var(--color-text-secondary)" }}
                        >
                          Artis
                        </p>
                      </div>
                    </Link>
                    <button
                      type="button"
                      onClick={(e) => removeFromHistory(key, e)}
                      className="p-2 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-fast shrink-0 opacity-70 group-hover:opacity-100 cursor-pointer"
                      aria-label={`Hapus ${artist.name} dari riwayat`}
                    >
                      <X size={15} />
                    </button>
                  </div>
                );
              }

              const { album } = item;
              return (
                <div
                  key={key}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-white/5 border border-transparent hover:border-white/10 transition-fast group select-none"
                >
                  <Link
                    href={`/album/${encodeURIComponent(album.id)}`}
                    onClick={() => handleSelectAlbum(album)}
                    className="flex items-center gap-3 min-w-0 flex-1"
                  >
                    <div className="w-11 h-11 rounded-md overflow-hidden shrink-0 bg-neutral-900 border border-white/10 flex items-center justify-center">
                      {album.artworkUrl ? (
                        <Image
                          src={album.artworkUrl}
                          alt=""
                          width={44}
                          height={44}
                          className="w-full h-full object-cover"
                          unoptimized
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <Disc size={18} className="text-white/40" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm font-medium truncate group-hover:text-accent transition-colors"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        {album.title}
                      </p>
                      <p
                        className="text-xs truncate mt-0.5"
                        style={{ color: "var(--color-text-secondary)" }}
                      >
                        Album &bull; {album.artist}
                      </p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={(e) => removeFromHistory(key, e)}
                    className="p-2 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-fast shrink-0 opacity-70 group-hover:opacity-100 cursor-pointer"
                    aria-label={`Hapus ${album.title} dari riwayat`}
                  >
                    <X size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!query && history.length === 0 && (
        <div
          className="text-center py-16 text-sm"
          style={{ color: "var(--color-text-muted)" }}
        >
          Cari lagu, artis, album, dan lirik favoritmu.
        </div>
      )}
    </div>
  );
}
