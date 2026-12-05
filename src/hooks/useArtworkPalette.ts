"use client";

import { useState, useEffect } from "react";
import {
  DEFAULT_ARTWORK_PALETTE,
  extractArtworkPalette,
  getCachedArtworkPalette,
  type ArtworkPalette,
} from "@/services/artwork-color";

export function useArtworkPalette(artworkUrl?: string | null): ArtworkPalette {
  const [palette, setPalette] = useState<ArtworkPalette>(() => {
    return getCachedArtworkPalette(artworkUrl) || DEFAULT_ARTWORK_PALETTE;
  });

  useEffect(() => {
    if (!artworkUrl) {
      setPalette(DEFAULT_ARTWORK_PALETTE);
      return;
    }

    const cached = getCachedArtworkPalette(artworkUrl);
    if (cached) {
      setPalette(cached);
      return;
    }

    let cancelled = false;
    void extractArtworkPalette(artworkUrl).then((extracted) => {
      if (!cancelled) {
        setPalette(extracted);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [artworkUrl]);

  return palette;
}
