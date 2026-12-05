"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { Search, X, Loader2, Clock, Trash2, Play, Mic2, Disc } from "lucide-react";
import { useSearch } from "@/features/search/useSearch";
import { TrackRow } from "@/components/track/TrackRow";
import { ArtistCard } from "@/components/artist/ArtistCard";
import { AlbumCard } from "@/components/album/AlbumCard";
import { playTrackDirectly } from "@/player/audio-engine";
import { usePlayerStore } from "@/stores/player-store";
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

export function SearchClient() {
  const { query, setQuery, results, loading, error } = useSearch();
  const { currentTrack, isPlaying } = usePlayerStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);

  useEffect(() => {
    try {
      // Remove legacy keyword-only history so partial typed words do not linger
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
  const isEmpty = query.trim().length > 0 && !loading && !hasResults && !error;

  const isArtistDirectMatch = Boolean(results.isArtistMatch && hasArtists);

  return (
    <div className="w-full max-w-2xl mx-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] md:pt-6 pb-2 overflow-x-hidden">
      <h1
        className="text-2xl font-semibold tracking-tight mb-4"
        style={{ color: "var(--color-text-primary)" }}
      >
        Pencarian
      </h1>

      {/* Search input */}
      <div
        className="relative flex items-center rounded-xl border mb-6"
        style={{
          backgroundColor: "var(--color-elevated)",
          borderColor: "var(--color-border)",
        }}
      >
        <Search
          size={18}
          className="absolute left-3 shrink-0"
          style={{ color: "var(--color-text-muted)" }}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          placeholder="Cari lagu, artis, lirik..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full py-3 pl-10 pr-10 bg-transparent text-sm outline-none"
          style={{ color: "var(--color-text-primary)" }}
          aria-label="Cari musik"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={200}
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

      {/* Loading */}
      {loading && (
        <div className="flex justify-center py-12" aria-live="polite" aria-label="Mencari...">
          <Loader2
            size={22}
            className="animate-spin"
            style={{ color: "var(--color-text-muted)" }}
          />
        </div>
      )}

      {/* Error */}
      {error && !loading && (
        <div
          className="text-center py-12 text-sm"
          style={{ color: "var(--color-error)" }}
          role="alert"
        >
          {error}
        </div>
      )}

      {/* Empty state */}
      {isEmpty && (
        <div
          className="text-center py-12 text-sm"
          style={{ color: "var(--color-text-muted)" }}
          aria-live="polite"
        >
          Tidak ada hasil untuk &ldquo;{query}&rdquo;
        </div>
      )}

      {/* Results */}
      {!loading && hasResults && (
        <div aria-live="polite">
          {/* Skenario A: Jika mencari nama artis -> Folder/Profil artis ada di PALING DEPAN */}
          {isArtistDirectMatch && hasArtists && (
            <section aria-labelledby="featured-artist-heading" className="mb-6">
              <h2
                id="featured-artist-heading"
                className="text-xs uppercase tracking-wider font-semibold mb-2.5 px-1 text-white/40"
              >
                Profil Artis
              </h2>
              <ArtistCard artist={results.artists[0]} featured onSelect={handleSelectArtist} />
            </section>
          )}

          {/* Skenario B & Fallback: Daftar Lagu */}
          {hasTracks && (
            <section aria-labelledby="tracks-heading" className="mb-6">
              <div className="flex items-center justify-between mb-2 px-1">
                <h2
                  id="tracks-heading"
                  className="text-xs uppercase tracking-wider font-semibold text-white/40"
                >
                  Lagu
                </h2>
                <span className="text-xs text-white/40 font-mono">
                  {results.tracks.length} lagu
                </span>
              </div>
              <div className="space-y-0.5">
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

          {/* Artis Terkait (Jika mencari lirik/judul lagu, ditaruh di bawah lagu, BUKAN di paling depan) */}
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

          {/* Album (Sebagai koleksi pelengkap di bagian bawah) */}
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

      {/* Search History section (selected songs, artists, albums) */}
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

          <div className="space-y-1">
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

      {/* Default state — no query & no history */}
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
