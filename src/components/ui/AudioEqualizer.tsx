"use client";

interface AudioEqualizerProps {
  isPlaying?: boolean;
  size?: "xs" | "sm" | "md";
  color?: string;
  className?: string;
  bars?: 3 | 4;
}

export function AudioEqualizer({
  isPlaying = true,
  size = "sm",
  color,
  className = "",
  bars = 3,
}: AudioEqualizerProps) {
  const sizeClass =
    size === "xs"
      ? "h-3 gap-[2px]"
      : size === "md"
        ? "h-4 gap-[2.5px]"
        : "h-3.5 gap-[2px]";

  const barWidth = size === "md" ? "w-[3px]" : "w-[2.5px]";
  const barColor = color || "var(--color-accent)";

  const animClasses = ["eq-bar-1", "eq-bar-2", "eq-bar-3", "eq-bar-4"];
  const restingHeights = ["32%", "58%", "38%", "46%"];

  return (
    <span
      className={`inline-flex items-end justify-center shrink-0 ${sizeClass} ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: bars }).map((_, idx) => (
        <span
          key={idx}
          className={`${barWidth} rounded-full transition-all duration-300 ${
            isPlaying ? animClasses[idx] : ""
          }`}
          style={{
            backgroundColor: barColor,
            height: isPlaying ? "100%" : restingHeights[idx],
          }}
        />
      ))}
    </span>
  );
}
