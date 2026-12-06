"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Moon, X, Check, TimerOff } from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";

interface SleepTimerModalProps {
  open: boolean;
  onClose: () => void;
}

const PRESETS: { label: string; value: number | "track"; hint?: string }[] = [
  { label: "15 menit", value: 15 },
  { label: "30 menit", value: 30 },
  { label: "45 menit", value: 45 },
  { label: "60 menit", value: 60 },
  { label: "Akhir lagu ini", value: "track", hint: "Berhenti setelah lagu selesai" },
];

export function formatSleepCountdown(endsAt: number | null, now: number): string {
  if (!endsAt) return "";
  const totalSec = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function SleepTimerModal({ open, onClose }: SleepTimerModalProps) {
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState(Date.now());
  const { sleepTimerMode, sleepTimerEndsAt, setSleepTimer, showQueueToast } = usePlayerStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || sleepTimerMode !== "duration" || !sleepTimerEndsAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open, sleepTimerMode, sleepTimerEndsAt]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!mounted || !open) return null;

  const isActive = sleepTimerMode !== "off";

  const handleSelect = (option: number | "track") => {
    setSleepTimer(option);
    showQueueToast(
      option === "track"
        ? "Sleep timer: berhenti di akhir lagu"
        : `Sleep timer diatur ${option} menit`
    );
    onClose();
  };

  const handleTurnOff = () => {
    setSleepTimer(null);
    showQueueToast("Sleep timer dimatikan");
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-150 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Sleep Timer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl border border-white/[0.09] bg-[#141416] shadow-[0_24px_70px_rgba(0,0,0,0.75)] overflow-hidden"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#42b4ec]/12 border border-[#42b4ec]/25 flex items-center justify-center text-[#42b4ec]">
              <Moon size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#f4f2ee]">Sleep Timer</h3>
              <p className="text-[11px] text-[#8d8a85]">
                {sleepTimerMode === "duration" && sleepTimerEndsAt
                  ? `Sisa ${formatSleepCountdown(sleepTimerEndsAt, now)} • fade-out 10 dtk`
                  : sleepTimerMode === "track"
                  ? "Aktif • berhenti di akhir lagu"
                  : "Jeda otomatis dengan fade-out halus"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-1.5 rounded-full text-white/55 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Tutup sleep timer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-3 space-y-1.5">
          {PRESETS.map((preset) => {
            const selected =
              preset.value === "track" && sleepTimerMode === "track";
            return (
              <button
                key={String(preset.value)}
                type="button"
                onClick={() => handleSelect(preset.value)}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-left transition-colors cursor-pointer touch-manipulation active:scale-[0.99] ${
                  selected
                    ? "bg-[#42b4ec]/15 border border-[#42b4ec]/30 text-[#f4f2ee]"
                    : "bg-white/[0.03] hover:bg-white/[0.08] border border-transparent text-[#f4f2ee]"
                }`}
              >
                <div>
                  <p className="text-sm font-medium">{preset.label}</p>
                  {preset.hint && (
                    <p className="text-[11px] text-[#8d8a85] mt-0.5">{preset.hint}</p>
                  )}
                </div>
                {selected && <Check size={16} className="text-[#42b4ec] shrink-0" />}
              </button>
            );
          })}

          {isActive && (
            <button
              type="button"
              onClick={handleTurnOff}
              className="w-full flex items-center justify-center gap-2 mt-2 px-4 py-3 rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-300 text-xs font-semibold transition-colors cursor-pointer touch-manipulation"
            >
              <TimerOff size={15} />
              <span>Matikan Sleep Timer</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
