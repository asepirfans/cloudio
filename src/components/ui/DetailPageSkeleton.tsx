interface DetailPageSkeletonProps {
  circularArtwork?: boolean;
  rows?: number;
}

export function DetailPageSkeleton({
  circularArtwork = false,
  rows = 8,
}: DetailPageSkeletonProps) {
  return (
    <div
      className="w-full max-w-2xl md:max-w-6xl mx-auto px-4 md:px-8 pt-[max(1rem,env(safe-area-inset-top))] md:pt-7 pb-24 md:pb-8 animate-pulse"
      aria-busy="true"
      aria-label="Memuat konten"
    >
      <div className="w-28 h-8 rounded-full bg-white/[0.06] mb-6" />

      <div className="lg:grid lg:grid-cols-12 lg:gap-8 xl:gap-10 lg:items-start">
        <div className="lg:col-span-5 xl:col-span-4 mb-6 lg:mb-0">
          <div className="rounded-2xl lg:rounded-3xl p-5 lg:p-6 border border-white/[0.07] bg-[#141416]">
            <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-end lg:items-start gap-4 lg:gap-5">
              <div
                className={`w-28 h-28 sm:w-36 sm:h-36 lg:w-full lg:h-auto lg:aspect-square lg:max-w-[270px] lg:mx-auto bg-white/[0.07] shrink-0 ${
                  circularArtwork ? "rounded-full" : "rounded-2xl"
                }`}
              />
              <div className="w-full space-y-3">
                <div className="w-20 h-5 rounded-full bg-white/[0.07]" />
                <div className="w-3/4 h-7 rounded-lg bg-white/[0.09]" />
                <div className="w-1/2 h-4 rounded-md bg-white/[0.06]" />
                <div className="flex items-center gap-2 pt-2">
                  <div className="h-10 flex-1 rounded-full bg-white/[0.09]" />
                  <div className="h-10 w-24 rounded-full bg-white/[0.06]" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 xl:col-span-8 lg:rounded-3xl lg:border lg:border-white/[0.07] lg:bg-white/[0.02] lg:p-5 space-y-2">
          <div className="hidden lg:flex items-center justify-between px-2 pb-3 mb-2 border-b border-white/[0.06]">
            <div className="w-24 h-3.5 rounded bg-white/[0.07]" />
            <div className="w-14 h-3.5 rounded bg-white/[0.05]" />
          </div>
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-xl">
              <div className="w-6 h-3.5 rounded bg-white/[0.05] shrink-0" />
              <div className="w-10 h-10 rounded-md bg-white/[0.07] shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="h-3.5 w-3/5 rounded bg-white/[0.08]" />
                <div className="h-3 w-2/5 rounded bg-white/[0.05]" />
              </div>
              <div className="w-16 h-7 rounded-full bg-white/[0.05] shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
