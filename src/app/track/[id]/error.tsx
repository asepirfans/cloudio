"use client";

import { DetailErrorView } from "@/components/ui/DetailErrorView";

export default function TrackError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <DetailErrorView
      title="Gagal Memuat Detail Lagu"
      onRetry={reset}
    />
  );
}
