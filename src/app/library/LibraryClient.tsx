"use client";

import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import {
  Download,
  ListMusic,
  Plus,
  Play,
  Shuffle,
  Trash2,
  HardDrive,
  Music2,
  Search,
  ArrowLeft,
  X,
  WifiOff,
  Heart,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { usePlaylistStore, type Playlist } from "@/stores/playlist-store";
import { useOfflineStorage } from "@/hooks/useOfflineStorage";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { usePlayerStore } from "@/stores/player-store";
import { playTrackDirectly } from "@/player/audio-engine";
import { formatBytes } from "@/services/offline-storage";
import { TrackRow } from "@/components/track/TrackRow";
import type { Track } from "@/types/music";

type LibraryTab = "liked" | "offline_bucket" | "playlists";

export function LibraryClient() {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<LibraryTab>("liked");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [bucketSearchQuery, setBucketSearchQuery] = useState("");
  const [likedSearchQuery, setLikedSearchQuery] = useState("");

  useEffect(() => {
    setMounted(true);
    try {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab === "liked" || tab === "offline_bucket" || tab === "playlists") {
        setActiveTab(tab);
      }
    } catch {}
  }, []);

  const { playlists, likedTracks, createPlaylist, deletePlaylist, removeTrackFromPlaylist, reorderTracks } = usePlaylistStore();
  const {
    offlineTracks,
    totalSize,
    formattedSize,
    loading: loadingOffline,
    removeTrack: removeOfflineTrack,
    clearBucket,
  } = useOfflineStorage();
  const { showQueueToast } = usePlayerStore();

  const selectedPlaylist = useMemo(() => {
    if (!selectedPlaylistId) return null;
    return playlists.find((p) => p.id === selectedPlaylistId) || null;
  }, [playlists, selectedPlaylistId]);
  const playlistPalette = useArtworkPalette(selectedPlaylist?.coverArt);

  const filteredLikedTracks = useMemo(() => {
    if (!likedSearchQuery.trim()) return likedTracks;
    const q = likedSearchQuery.toLowerCase().trim();
    return likedTracks.filter(
      (track) =>
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q)
    );
  }, [likedTracks, likedSearchQuery]);

  const handlePlayLiked = (shuffle = false) => {
    if (likedTracks.length === 0) return;
    let tracks = likedTracks;
    if (shuffle) {
      tracks = [...tracks].sort(() => Math.random() - 0.5);
    }
    playTrackDirectly(tracks[0], {
      queue: tracks,
      index: 0,
    });
    showQueueToast(
      shuffle ? "Memutar acak Lagu Disukai" : "Memutar Lagu Disukai",
      `${tracks.length} Lagu`
    );
  };

  const filteredOfflineTracks = useMemo(() => {
    if (!bucketSearchQuery.trim()) return offlineTracks;
    const q = bucketSearchQuery.toLowerCase().trim();
    return offlineTracks.filter(
      (item) =>
        item.track.title.toLowerCase().includes(q) ||
        item.track.artist.toLowerCase().includes(q)
    );
  }, [offlineTracks, bucketSearchQuery]);

  const handlePlayAllOffline = (shuffle = false) => {
    if (offlineTracks.length === 0) return;
    let tracks = offlineTracks.map((item) => item.track);
    if (shuffle) {
      tracks = [...tracks].sort(() => Math.random() - 0.5);
    }
    playTrackDirectly(tracks[0], {
      queue: tracks,
      index: 0,
    });
    showQueueToast(
      shuffle ? "Memutar acak lagu offline" : "Memutar seluruh lagu offline",
      `${tracks.length} Lagu`
    );
  };

  const handleClearBucket = () => {
    if (window.confirm("Apakah Anda yakin ingin mengosongkan seluruh lagu di bucket offline?")) {
      clearBucket();
      showQueueToast("Bucket offline telah dikosongkan");
    }
  };

  const handleCreatePlaylistSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const created = createPlaylist(newPlaylistName.trim());
    showQueueToast("Playlist dibuat", created.name);
    setNewPlaylistName("");
    setIsCreatingPlaylist(false);
    setSelectedPlaylistId(created.id);
  };

  const handleDeletePlaylist = (playlist: Playlist) => {
    if (window.confirm(`Hapus playlist "${playlist.name}"?`)) {
      deletePlaylist(playlist.id);
      setSelectedPlaylistId(null);
      showQueueToast("Playlist dihapus", playlist.name);
    }
  };

  const handlePlayPlaylist = (playlist: Playlist, shuffle = false) => {
    if (playlist.tracks.length === 0) return;
    let tracks = playlist.tracks;
    if (shuffle) {
      tracks = [...tracks].sort(() => Math.random() - 0.5);
    }
    playTrackDirectly(tracks[0], {
      queue: tracks,
      index: 0,
    });
    showQueueToast(
      shuffle ? "Memutar acak playlist" : "Memutar playlist",
      playlist.name
    );
  };

  return (
    <div className="w-full max-w-2xl md:max-w-6xl mx-auto px-4 md:px-8 pt-[max(1rem,env(safe-area-inset-top))] md:pt-7 pb-24 md:pb-8 overflow-x-hidden">
      {selectedPlaylist ? (
        <div className="space-y-5 animate-in fade-in duration-200">
          <button
            type="button"
            onClick={() => setSelectedPlaylistId(null)}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] transition-fast cursor-pointer active:scale-95"
          >
            <ArrowLeft size={15} />
            <span>Kembali ke Semua Playlist</span>
          </button>

          <div className="lg:grid lg:grid-cols-12 lg:gap-8 xl:gap-10 lg:items-start">
            <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-7 mb-6 lg:mb-0">
              <div
                className="relative overflow-hidden rounded-2xl lg:rounded-3xl p-5 lg:p-6 border border-white/[0.08] shadow-xl shadow-black/40 transition-all duration-700"
                style={{
                  background: `linear-gradient(180deg, rgba(${playlistPalette.accentRgb}, 0.13) 0%, #161618 52%, #131315 100%)`,
                }}
              >
                <div className="relative z-10 flex flex-col sm:flex-row lg:flex-col items-start sm:items-end lg:items-start gap-4 lg:gap-5">
                  <div className="w-28 h-28 sm:w-36 sm:h-36 lg:w-full lg:h-auto lg:aspect-square lg:max-w-[270px] lg:mx-auto rounded-2xl overflow-hidden bg-white/5 border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.55)] shrink-0 relative flex items-center justify-center">
                    {selectedPlaylist.coverArt ? (
                      <Image
                        src={selectedPlaylist.coverArt}
                        alt=""
                        width={280}
                        height={280}
                        className="w-full h-full object-cover"
                        unoptimized
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <ListMusic size={48} className="text-white/20" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 w-full">
                    <span
                      className="inline-block text-[11px] uppercase tracking-wider font-semibold px-2.5 py-0.5 rounded-full border transition-colors duration-500"
                      style={{
                        backgroundColor: `rgba(${playlistPalette.accentRgb}, 0.16)`,
                        borderColor: `rgba(${playlistPalette.accentRgb}, 0.34)`,
                        color: playlistPalette.softTextHex,
                      }}
                    >
                      Playlist Pribadi
                    </span>
                    <h1 className="text-xl sm:text-2xl font-bold text-white mt-2 line-clamp-2 leading-tight">
                      {selectedPlaylist.name}
                    </h1>
                    {selectedPlaylist.description && (
                      <p className="text-xs text-white/55 mt-1.5 line-clamp-2">
                        {selectedPlaylist.description}
                      </p>
                    )}
                    <p className="text-xs text-white/45 mt-2 flex items-center gap-2 font-mono">
                      <span>{selectedPlaylist.tracks.length} Lagu</span>
                      <span>•</span>
                      <span>Diperbarui {new Date(selectedPlaylist.updatedAt).toLocaleDateString("id-ID")}</span>
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mt-5">
                      <button
                        type="button"
                        onClick={() => handlePlayPlaylist(selectedPlaylist, false)}
                        disabled={selectedPlaylist.tracks.length === 0}
                        className="flex-1 sm:flex-none lg:flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-full hover:brightness-110 disabled:opacity-40 text-[#05070b] font-semibold text-xs transition-fast cursor-pointer"
                        style={{
                          backgroundColor: playlistPalette.accentHex,
                          boxShadow: `0 8px 24px rgba(${playlistPalette.accentRgb}, 0.25)`,
                        }}
                      >
                        <Play size={14} className="fill-black ml-0.5" />
                        <span>Putar Semua</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePlayPlaylist(selectedPlaylist, true)}
                        disabled={selectedPlaylist.tracks.length === 0}
                        className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-white font-medium text-xs border border-white/10 transition-fast cursor-pointer"
                      >
                        <Shuffle size={14} />
                        <span>Acak</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeletePlaylist(selectedPlaylist)}
                        className="flex items-center justify-center gap-1.5 p-2.5 rounded-full text-xs text-white/45 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-fast cursor-pointer"
                        title="Hapus Playlist"
                        aria-label="Hapus Playlist"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </aside>

            <section className="lg:col-span-7 xl:col-span-8 w-full lg:rounded-3xl lg:border lg:border-white/[0.07] lg:bg-white/[0.02] lg:p-5">
              <div className="hidden lg:flex items-center justify-between px-2 pb-3 mb-2 border-b border-white/[0.07]">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-white/50">
                  Daftar Lagu
                </h2>
                <span className="text-xs text-white/40 font-mono">
                  {selectedPlaylist.tracks.length} lagu
                </span>
              </div>

              <div className="space-y-1">
                {selectedPlaylist.tracks.length === 0 ? (
                  <div className="text-center py-16 border border-dashed border-white/10 rounded-2xl p-6">
                    <Music2 size={32} className="mx-auto text-white/20 mb-2" />
                    <p className="text-sm text-white/70 font-medium">Playlist masih kosong</p>
                    <p className="text-xs text-white/40 mt-1 max-w-xs mx-auto">
                      Cari lagu favoritmu dan tekan menu opsi titik tiga untuk memasukkannya ke playlist ini.
                    </p>
                  </div>
                ) : (
                  selectedPlaylist.tracks.map((track, i) => (
                    <div key={`${track.id}-${i}`} className="flex items-center gap-1 group">
                      <div className="flex-1 min-w-0">
                        <TrackRow
                          track={track}
                          index={i}
                          queue={selectedPlaylist.tracks}
                        />
                      </div>
                      {selectedPlaylist.tracks.length > 1 && (
                        <div className="flex flex-col shrink-0 opacity-70 lg:opacity-0 lg:group-hover:opacity-100 transition-fast">
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => reorderTracks(selectedPlaylist.id, i, i - 1)}
                            className="p-1 rounded text-white/40 hover:text-white hover:bg-white/10 disabled:opacity-20 cursor-pointer"
                            aria-label="Naikkan urutan lagu"
                            title="Naikkan urutan"
                          >
                            <ChevronUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={i === selectedPlaylist.tracks.length - 1}
                            onClick={() => reorderTracks(selectedPlaylist.id, i, i + 1)}
                            className="p-1 rounded text-white/40 hover:text-white hover:bg-white/10 disabled:opacity-20 cursor-pointer"
                            aria-label="Turunkan urutan lagu"
                            title="Turunkan urutan"
                          >
                            <ChevronDown size={13} />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          removeTrackFromPlaylist(selectedPlaylist.id, track.id);
                          showQueueToast("Lagu dihapus dari playlist", track.title);
                        }}
                        className="p-2 rounded-lg text-white/30 hover:text-red-400 hover:bg-white/5 transition-fast opacity-70 lg:opacity-0 lg:group-hover:opacity-100 shrink-0 cursor-pointer"
                        title="Hapus dari playlist"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
                Koleksi Kamu
              </h1>
              <p className="hidden md:block text-sm text-white/50 mt-1">
                Kelola lagu offline dan playlist pribadimu
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setNewPlaylistName(`Playlist Saya #${playlists.length + 1}`);
                setIsCreatingPlaylist(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] text-[#090b0e] font-semibold text-xs transition-colors active:scale-95 cursor-pointer"
            >
              <Plus size={15} strokeWidth={2.4} />
              <span>Playlist Baru</span>
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("liked")}
              className={`shrink-0 flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === "liked"
                  ? "bg-[#f4f2ee] text-[#111113] font-bold"
                  : "bg-white/[0.06] text-[#b4b1ac] border border-white/[0.07] hover:bg-white/[0.11] hover:text-[#f4f2ee]"
              }`}
            >
              <Heart
                size={13}
                className={activeTab === "liked" ? "text-[#d94d5f] fill-current" : "text-[#f26d7d] fill-current"}
              />
              <span>Disukai</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${activeTab === "liked" ? "bg-black/15 text-[#111113] font-bold" : "bg-white/10 text-white/70"}`}>
                {likedTracks.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("playlists")}
              className={`shrink-0 flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === "playlists"
                  ? "bg-[#f4f2ee] text-[#111113] font-bold"
                  : "bg-white/[0.06] text-[#b4b1ac] border border-white/[0.07] hover:bg-white/[0.11] hover:text-[#f4f2ee]"
              }`}
            >
              <ListMusic size={13} className={activeTab === "playlists" ? "text-[#111113]" : "text-[#42b4ec]"} />
              <span>Playlist Saya</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${activeTab === "playlists" ? "bg-black/15 text-[#111113] font-bold" : "bg-white/10 text-white/70"}`}>
                {playlists.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("offline_bucket")}
              className={`shrink-0 flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === "offline_bucket"
                  ? "bg-[#f4f2ee] text-[#111113] font-bold"
                  : "bg-white/[0.06] text-[#b4b1ac] border border-white/[0.07] hover:bg-white/[0.11] hover:text-[#f4f2ee]"
              }`}
            >
              <Download size={13} className={activeTab === "offline_bucket" ? "text-[#111113]" : "text-[#42b4ec]"} />
              <span>Bucket Offline</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${activeTab === "offline_bucket" ? "bg-black/15 text-[#111113] font-bold" : "bg-white/10 text-white/70"}`}>
                {offlineTracks.length}
              </span>
            </button>
          </div>

          {activeTab === "liked" && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div
                className="rounded-2xl p-4 md:p-5 border border-white/[0.08] space-y-3"
                style={{
                  background: "linear-gradient(145deg, rgba(242, 109, 125, 0.12) 0%, #161618 55%, #141416 100%)",
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#f26d7d]/15 border border-[#f26d7d]/30 flex items-center justify-center text-[#f26d7d]">
                      <Heart size={18} className="fill-current" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#f4f2ee]">Lagu Disukai</h3>
                      <p className="text-[11px] text-[#a6a39e]">
                        Otomatis memengaruhi racikan Cloudio AI DJ
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-[#f4f2ee] font-mono">{likedTracks.length}</p>
                    <p className="text-[10px] text-white/45">Lagu</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => handlePlayLiked(false)}
                    disabled={likedTracks.length === 0}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] disabled:opacity-40 text-[#090b0e] font-semibold text-xs transition-colors cursor-pointer"
                  >
                    <Play size={12} className="fill-current ml-0.5" />
                    <span>Putar Semua</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePlayLiked(true)}
                    disabled={likedTracks.length === 0}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-[#f4f2ee] font-medium text-xs border border-white/10 transition-colors cursor-pointer"
                  >
                    <Shuffle size={12} />
                    <span>Acak</span>
                  </button>
                </div>
              </div>

              {likedTracks.length > 3 && (
                <div className="relative flex items-center rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                  <Search size={14} className="text-white/40 shrink-0 mr-2" />
                  <input
                    type="text"
                    placeholder="Cari di lagu disukai..."
                    value={likedSearchQuery}
                    onChange={(e) => setLikedSearchQuery(e.target.value)}
                    className="w-full bg-transparent text-xs text-white placeholder-white/40 outline-none"
                  />
                  {likedSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setLikedSearchQuery("")}
                      className="text-white/40 hover:text-white transition-fast ml-1 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-1">
                {likedTracks.length === 0 ? (
                  <div className="text-center py-16 border border-dashed border-white/10 rounded-2xl p-6">
                    <Heart size={32} className="mx-auto text-white/20 mb-2" />
                    <p className="text-sm text-white/75 font-medium">Belum ada lagu disukai</p>
                    <p className="text-xs text-white/45 mt-1 max-w-sm mx-auto">
                      Ketuk ikon hati pada lagu mana pun atau di pemutar musik untuk menyimpannya di sini.
                    </p>
                  </div>
                ) : filteredLikedTracks.length === 0 ? (
                  <div className="py-8 text-center text-xs text-white/45">
                    Tidak ada lagu cocok dengan &ldquo;{likedSearchQuery}&rdquo;
                  </div>
                ) : (
                  filteredLikedTracks.map((track, i) => (
                    <TrackRow
                      key={`${track.id}-${i}`}
                      track={track}
                      index={i}
                      queue={likedTracks}
                    />
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "offline_bucket" && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="rounded-2xl p-4 md:p-5 bg-[#18181b] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
                      <HardDrive size={18} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white">Bucket Lagu Offline</h3>
                      <p className="text-[11px] text-white/50">
                        Disimpan di memori perangkat • 100% tanpa internet
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-sky-400">{formattedSize}</p>
                    <p className="text-[10px] text-white/40">{offlineTracks.length} Lagu</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handlePlayAllOffline(false)}
                      disabled={offlineTracks.length === 0}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-sky-400 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-xs transition-fast cursor-pointer"
                    >
                      <Play size={12} className="fill-black ml-0.5" />
                      <span>Putar Bucket</span>
                    </button>

                    <button
                      onClick={() => handlePlayAllOffline(true)}
                      disabled={offlineTracks.length === 0}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white font-medium text-xs border border-white/10 transition-fast cursor-pointer"
                    >
                      <Shuffle size={12} />
                      <span>Acak</span>
                    </button>
                  </div>

                  {offlineTracks.length > 0 && (
                    <button
                      onClick={handleClearBucket}
                      className="text-[11px] text-white/40 hover:text-red-400 transition-fast py-1 px-2 rounded-lg hover:bg-white/5"
                    >
                      Kosongkan Bucket
                    </button>
                  )}
                </div>
              </div>

              {offlineTracks.length > 3 && (
                <div className="relative flex items-center rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                  <Search size={14} className="text-white/40 shrink-0 mr-2" />
                  <input
                    type="text"
                    placeholder="Cari lagu di bucket offline..."
                    value={bucketSearchQuery}
                    onChange={(e) => setBucketSearchQuery(e.target.value)}
                    className="w-full bg-transparent text-xs text-white placeholder-white/40 outline-none"
                  />
                  {bucketSearchQuery && (
                    <button
                      onClick={() => setBucketSearchQuery("")}
                      className="text-white/40 hover:text-white transition-fast ml-1"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-1">
                {loadingOffline ? (
                  <div className="py-12 text-center text-xs text-white/40">
                    Memuat bucket offline...
                  </div>
                ) : offlineTracks.length === 0 ? (
                  <div className="text-center py-16 border border-dashed border-white/10 rounded-2xl p-6">
                    <WifiOff size={32} className="mx-auto text-white/20 mb-2" />
                    <p className="text-sm text-white/70 font-medium">Bucket offline masih kosong</p>
                    <p className="text-xs text-white/40 mt-1 max-w-sm mx-auto">
                      Gunakan tombol titik tiga pada lagu manapun lalu pilih &ldquo;Simpan ke Bucket Offline&rdquo; untuk dapat memutarnya di mana saja tanpa kuota.
                    </p>
                  </div>
                ) : filteredOfflineTracks.length === 0 ? (
                  <div className="py-8 text-center text-xs text-white/40">
                    Tidak ada lagu cocok dengan pencarian &ldquo;{bucketSearchQuery}&rdquo;
                  </div>
                ) : (
                  filteredOfflineTracks.map((item, i) => (
                    <div key={item.id} className="flex items-center gap-2 group">
                      <div className="flex-1 min-w-0">
                        <TrackRow
                          track={item.track}
                          index={i}
                          queue={offlineTracks.map((t) => t.track)}
                        />
                      </div>
                      <div className="flex items-center gap-2 shrink-0 pr-1">
                        <span className="text-[11px] text-white/40 font-mono hidden sm:inline">
                          {formatBytes(item.size)}
                        </span>
                        <button
                          onClick={() => {
                            removeOfflineTrack(item.id);
                            showQueueToast("Dihapus dari bucket offline", item.track.title);
                          }}
                          className="p-2 rounded-lg text-white/30 hover:text-red-400 hover:bg-white/5 transition-fast opacity-0 group-hover:opacity-100"
                          title="Hapus dari bucket offline"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "playlists" && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {playlists.length === 0 ? (
                  <div className="col-span-full text-center py-20 px-6 border border-dashed border-white/10 rounded-2xl">
                    <ListMusic size={36} className="mx-auto text-white/20 mb-3" />
                    <p className="text-base font-semibold text-white">Belum ada playlist</p>
                    <p className="text-xs text-white/40 mt-1 max-w-xs mx-auto mb-5">
                      Buat playlist untuk menyimpan lagu-lagu favoritmu.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setNewPlaylistName(`Playlist Saya #${playlists.length + 1}`);
                        setIsCreatingPlaylist(true);
                      }}
                      className="px-5 py-2.5 rounded-full bg-sky-400 hover:bg-sky-300 text-black font-bold text-xs hover:scale-105 transition-all cursor-pointer shadow-lg shadow-sky-500/20"
                    >
                      Buat Playlist
                    </button>
                  </div>
                ) : (
                  playlists.map((pl) => (
                    <div
                      key={pl.id}
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className="group flex items-center gap-3.5 p-3 rounded-2xl bg-white/[0.025] hover:bg-white/[0.07] border border-white/[0.06] hover:border-sky-400/30 transition-all cursor-pointer select-none"
                    >
                      <div className="w-14 h-14 rounded-lg overflow-hidden bg-white/5 border border-white/10 shrink-0 flex items-center justify-center relative shadow-md">
                        {pl.coverArt ? (
                          <Image
                            src={pl.coverArt}
                            alt=""
                            width={56}
                            height={56}
                            className="w-full h-full object-cover"
                            unoptimized
                          />
                        ) : (
                          <ListMusic size={22} className="text-white/30" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-semibold text-white group-hover:text-sky-400 truncate transition-fast">
                          {pl.name}
                        </h4>
                        <p className="text-xs text-white/40 truncate mt-0.5">
                          Playlist • {pl.tracks.length} lagu
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayPlaylist(pl, false);
                        }}
                        disabled={pl.tracks.length === 0}
                        className="w-9 h-9 rounded-full bg-white/10 group-hover:bg-sky-400 text-white group-hover:text-black flex items-center justify-center transition-all opacity-0 group-hover:opacity-100 disabled:opacity-30 shrink-0 cursor-pointer shadow-lg"
                        title="Putar Playlist"
                      >
                        <Play size={14} className="fill-current ml-0.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {isCreatingPlaylist && mounted && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => {
            setIsCreatingPlaylist(false);
            setNewPlaylistName("");
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="w-full max-w-sm rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center animate-in zoom-in-95 duration-150"
            style={{
              backgroundColor: "#18181c",
              border: "1px solid rgba(255, 255, 255, 0.12)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-xl font-bold tracking-tight text-white mb-6">
              Beri nama playlist-mu
            </h2>

            <form onSubmit={handleCreatePlaylistSubmit} className="w-full">
              <input
                type="text"
                autoFocus
                placeholder="Nama playlist"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                className="w-full text-center text-xl font-bold text-white bg-transparent border-b-2 border-white/20 focus:border-sky-400 pb-2 mb-8 outline-none transition-colors placeholder:text-white/30"
              />

              <div className="flex items-center justify-center gap-3 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingPlaylist(false);
                    setNewPlaylistName("");
                  }}
                  className="flex-1 py-3 rounded-full border border-white/20 text-white font-semibold text-sm hover:bg-white/10 transition-fast cursor-pointer active:scale-95"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!newPlaylistName.trim()}
                  className="flex-1 py-3 rounded-full bg-sky-400 hover:bg-sky-400 disabled:opacity-40 disabled:hover:bg-sky-400 text-black font-bold text-sm transition-fast cursor-pointer shadow-lg shadow-sky-500/20 active:scale-95"
                >
                  Buat
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
