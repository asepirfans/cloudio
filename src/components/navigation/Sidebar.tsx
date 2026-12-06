"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Home, Search, Library, ListMusic, Play, HardDrive, AudioLines, Heart } from "lucide-react";
import { clsx } from "clsx";
import { usePlaylistStore } from "@/stores/playlist-store";
import { useOfflineStorage } from "@/hooks/useOfflineStorage";
import { playTrackDirectly } from "@/player/audio-engine";
import { SongRecognizerModal } from "@/components/recognize/SongRecognizerModal";

const NAV_ITEMS = [
  { href: "/", label: "Beranda", icon: Home },
  { href: "/search", label: "Pencarian", icon: Search },
  { href: "/library", label: "Koleksi", icon: Library },
] as const;

export function Sidebar() {
  const pathname = usePathname();
  const { playlists, likedTracks } = usePlaylistStore();
  const { offlineTracks, formattedSize } = useOfflineStorage();
  const [showRecognizer, setShowRecognizer] = useState(false);

  return (
    <aside
      className="hidden md:flex flex-col w-60 lg:w-64 shrink-0 h-full rounded-2xl border border-white/[0.07] bg-[#131315] overflow-hidden"
      aria-label="Sidebar Cloudio"
    >
      <div className="px-5 pt-5 pb-4 border-b border-white/[0.06]">
        <Link
          href="/"
          className="inline-flex items-center group transition-opacity hover:opacity-90"
          aria-label="Cloudio beranda"
        >
          <Image
            src="/logo-horizontal.png"
            alt="Cloudio"
            width={136}
            height={30}
            className="h-7 w-auto object-contain"
            priority
          />
        </Link>
      </div>

      <nav className="px-3 pt-4 pb-3" aria-label="Main navigation">
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive =
              href === "/" ? pathname === "/" : pathname.startsWith(href);

            return (
              <li key={href}>
                <Link
                  href={href}
                  className={clsx(
                    "flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors",
                    isActive
                      ? "bg-white/[0.09] text-[#f4f2ee]"
                      : "text-[#a6a39e] hover:text-[#f4f2ee] hover:bg-white/[0.04]"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon
                    size={18}
                    strokeWidth={isActive ? 2.2 : 1.8}
                    className={isActive ? "text-[#42b4ec]" : undefined}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </Link>
              </li>
            );
          })}

          <li>
            <button
              type="button"
              onClick={() => setShowRecognizer(true)}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-[#a6a39e] hover:text-[#f4f2ee] hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <AudioLines size={18} strokeWidth={1.9} className="text-[#42b4ec]" aria-hidden="true" />
              <span>Deteksi Lagu</span>
            </button>
          </li>
        </ul>
      </nav>

      <div className="flex-1 min-h-0 flex flex-col px-3 pt-3 border-t border-white/[0.06]">
        <div className="flex items-center justify-between px-2.5 mb-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
            Playlist Kamu
          </span>
          <Link
            href="/library"
            className="text-[11px] font-medium text-sky-400/80 hover:text-sky-300 transition-colors"
          >
            Kelola
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
          <div className="group flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.05] transition-colors">
            <Link
              href="/library?tab=liked"
              className="flex items-center gap-2.5 min-w-0 flex-1"
            >
              <div className="w-9 h-9 rounded-lg bg-[#f26d7d]/15 border border-[#f26d7d]/25 shrink-0 flex items-center justify-center text-[#f26d7d]">
                <Heart size={15} className="fill-current" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-white/90 group-hover:text-white truncate">
                  Lagu Disukai
                </p>
                <p className="text-[11px] text-white/40 truncate">
                  {likedTracks.length} lagu
                </p>
              </div>
            </Link>

            {likedTracks.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  playTrackDirectly(likedTracks[0], {
                    queue: likedTracks,
                    index: 0,
                  })
                }
                className="w-7 h-7 rounded-full bg-sky-400 text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:bg-sky-300 active:scale-95 shrink-0 cursor-pointer"
                aria-label="Putar Lagu Disukai"
                title="Putar Lagu Disukai"
              >
                <Play size={12} className="fill-black ml-0.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {playlists.length === 0 ? (
            <Link
              href="/library"
              className="block px-3 py-3 rounded-xl border border-dashed border-white/10 hover:border-sky-400/35 hover:bg-sky-500/5 transition-all text-xs text-white/50 hover:text-white/80"
            >
              Belum ada playlist. Buat playlist pertamamu di Koleksi.
            </Link>
          ) : (
            playlists.slice(0, 8).map((pl) => (
              <div
                key={pl.id}
                className="group flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.05] transition-colors"
              >
                <Link
                  href="/library"
                  className="flex items-center gap-2.5 min-w-0 flex-1"
                >
                  <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/[0.06] border border-white/10 shrink-0 flex items-center justify-center">
                    {pl.coverArt ? (
                      <Image
                        src={pl.coverArt}
                        alt=""
                        width={36}
                        height={36}
                        className="w-full h-full object-cover"
                        unoptimized
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <ListMusic size={15} className="text-white/40" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white/85 group-hover:text-white truncate">
                      {pl.name}
                    </p>
                    <p className="text-[11px] text-white/40 truncate">
                      {pl.tracks.length} lagu
                    </p>
                  </div>
                </Link>

                {pl.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      playTrackDirectly(pl.tracks[0], {
                        queue: pl.tracks,
                        index: 0,
                      })
                    }
                    className="w-7 h-7 rounded-full bg-sky-400 text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:bg-sky-300 active:scale-95 shrink-0 cursor-pointer"
                    aria-label={`Putar playlist ${pl.name}`}
                    title={`Putar ${pl.name}`}
                  >
                    <Play size={12} className="fill-black ml-0.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="p-3 border-t border-white/[0.06]">
        <Link
          href="/library"
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.035] border border-white/[0.07] hover:bg-white/[0.06] hover:border-white/[0.12] transition-colors group"
        >
          <div className="w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center text-[#42b4ec] shrink-0">
            <HardDrive size={15} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#f4f2ee] transition-colors truncate">
              Bucket Offline
            </p>
            <p className="text-[11px] text-[#8d8a85] truncate">
              {offlineTracks.length} lagu &bull; {formattedSize}
            </p>
          </div>
        </Link>
      </div>
      <SongRecognizerModal
        open={showRecognizer}
        onClose={() => setShowRecognizer(false)}
      />
    </aside>
  );
}
