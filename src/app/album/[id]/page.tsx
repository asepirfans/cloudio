import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { musicService } from "@/services/music-service";
import { AlbumDetailClient } from "./AlbumDetailClient";

export const revalidate = 3600;

const ALBUM_ID_REGEX = /^(?:ytm:)?[A-Za-z0-9_-]{1,128}$/;

const getAlbumCached = cache(async (rawId: string) => {
  if (!rawId || rawId.length > 160) return null;
  let decodedId: string;
  try {
    decodedId = decodeURIComponent(rawId);
  } catch {
    return null;
  }
  if (!ALBUM_ID_REGEX.test(decodedId)) return null;
  return musicService.getAlbum(decodedId);
});

interface AlbumPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: AlbumPageProps): Promise<Metadata> {
  const { id } = await params;

  try {
    const album = await getAlbumCached(id);
    if (!album) {
      return {
        title: "Album Tidak Ditemukan",
      };
    }

    return {
      title: `${album.title} - ${album.artist} | Cloudio`,
      description: `Dengarkan album ${album.title} oleh ${album.artist} di Cloudio.`,
    };
  } catch {
    return {
      title: "Album | Cloudio",
    };
  }
}

export default async function AlbumPage({ params }: AlbumPageProps) {
  const { id } = await params;

  try {
    const album = await getAlbumCached(id);

    if (!album) {
      notFound();
    }

    return <AlbumDetailClient album={album} />;
  } catch (err) {
    console.error("[AlbumPage] Error loading album:", err);
    notFound();
  }
}
