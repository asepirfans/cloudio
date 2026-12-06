"use client";

import { DetailErrorView } from "@/components/ui/DetailErrorView";

export default function ArtistError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <DetailErrorView
      title="Gagal Memuat Profil Artis"
      onRetry={reset}
    />
  );
}
