import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { musicService } from "@/services/music-service";
import { ArtistDetailClient } from "./ArtistDetailClient";

export const revalidate = 3600;

const ARTIST_ID_REGEX = /^(?:ytm:)?[A-Za-z0-9_-]{1,128}$/;

const getArtistCached = cache(async (rawId: string) => {
  if (!rawId || rawId.length > 160) return null;
  let decodedId: string;
  try {
    decodedId = decodeURIComponent(rawId);
  } catch {
    return null;
  }
  if (!ARTIST_ID_REGEX.test(decodedId)) return null;
  return musicService.getArtist(decodedId);
});

interface ArtistPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: ArtistPageProps): Promise<Metadata> {
  const { id } = await params;

  try {
    const artist = await getArtistCached(id);
    if (!artist) {
      return {
        title: "Artis Tidak Ditemukan",
      };
    }

    return {
      title: `${artist.name} - Lagu Populer | Cloudio`,
      description: `Dengarkan kumpulan lagu terpopuler dari ${artist.name} di Cloudio.`,
    };
  } catch {
    return {
      title: "Artis | Cloudio",
    };
  }
}

export default async function ArtistPage({ params }: ArtistPageProps) {
  const { id } = await params;

  try {
    const artist = await getArtistCached(id);

    if (!artist) {
      notFound();
    }

    return <ArtistDetailClient artist={artist} />;
  } catch (err) {
    console.error("[ArtistPage] Error loading artist:", err);
    notFound();
  }
}
