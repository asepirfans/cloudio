"use client";

import { DetailErrorView } from "@/components/ui/DetailErrorView";

export default function AlbumError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <DetailErrorView
      title="Gagal Memuat Album"
      onRetry={reset}
    />
  );
}
