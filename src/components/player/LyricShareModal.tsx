"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Share2, Download, Loader2, Languages, RectangleVertical, Square } from "lucide-react";
import {
  renderLyricCardBlob,
  downloadLyricCardBlob,
  shareLyricCardBlob,
  type LyricCardFormat,
  type LyricCardTheme,
} from "@/services/lyric-card";
import { useArtworkPalette } from "@/hooks/useArtworkPalette";
import { usePlayerStore } from "@/stores/player-store";
import type { Track } from "@/types/music";

interface LyricShareModalProps {
  open: boolean;
  onClose: () => void;
  track: Track;
  lines: string[];
  translations?: string[];
  initialIncludeTranslation?: boolean;
}

const THEMES: { id: LyricCardTheme; label: string; swatch: string }[] = [
  { id: "cover", label: "Warna Cover", swatch: "linear-gradient(135deg, #42b4ec, #1b1d24)" },
  { id: "charcoal", label: "Charcoal", swatch: "linear-gradient(135deg, #24252a, #101012)" },
  { id: "espresso", label: "Espresso", swatch: "linear-gradient(135deg, #433223, #17120e)" },
];

export function LyricShareModal({
  open,
  onClose,
  track,
  lines,
  translations,
  initialIncludeTranslation = false,
}: LyricShareModalProps) {
  const [mounted, setMounted] = useState(false);
  const [format, setFormat] = useState<LyricCardFormat>("story");
  const [theme, setTheme] = useState<LyricCardTheme>("cover");
  const [includeTranslation, setIncludeTranslation] = useState(initialIncludeTranslation);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [renderedBlob, setRenderedBlob] = useState<Blob | null>(null);
  const [rendering, setRendering] = useState(false);
  const [sharing, setSharing] = useState(false);
  const palette = useArtworkPalette(track.artworkUrl);
  const showQueueToast = usePlayerStore((s) => s.showQueueToast);

  const hasTranslations = Boolean(
    translations && translations.some((t) => Boolean(t?.trim()))
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setIncludeTranslation(initialIncludeTranslation && hasTranslations);
  }, [initialIncludeTranslation, hasTranslations, open]);

  useEffect(() => {
    if (!open || lines.length === 0) return;
    let cancelled = false;
    let createdUrl: string | null = null;
    setRendering(true);

    renderLyricCardBlob({
      title: track.title,
      artist: track.artist,
      artworkUrl: track.artworkUrl,
      lines,
      translations,
      includeTranslation: includeTranslation && hasTranslations,
      format,
      theme,
      accentRgb: palette.accentRgb,
      accentHex: palette.accentHex,
    })
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setRenderedBlob(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return createdUrl;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    track.title,
    track.artist,
    track.artworkUrl,
    lines,
    translations,
    includeTranslation,
    hasTranslations,
    format,
    theme,
    palette.accentRgb,
    palette.accentHex,
  ]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!mounted || !open) return null;

  const handleShare = async () => {
    if (!renderedBlob || sharing) return;
    setSharing(true);
    try {
      const outcome = await shareLyricCardBlob(renderedBlob, track.artist, track.title);
      if (outcome === "shared") {
        showQueueToast("Kartu lirik dibagikan", track.title);
      } else if (outcome === "downloaded") {
        showQueueToast("Kartu lirik disimpan ke perangkat", track.title);
      }
    } finally {
      setSharing(false);
    }
  };

  const handleDownload = () => {
    if (!renderedBlob) return;
    downloadLyricCardBlob(renderedBlob, track.artist, track.title);
    showQueueToast("Kartu lirik disimpan (PNG)", track.title);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Bagikan Kartu Lirik"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/[0.1] bg-[#141416] shadow-[0_24px_70px_rgba(0,0,0,0.8)] flex flex-col"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/[0.07] shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-[#f4f2ee]">Bagikan Kartu Lirik</h3>
            <p className="text-[11px] text-[#8d8a85]">
              Siap untuk IG Story, WhatsApp Status, atau disimpan
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-1.5 rounded-full text-white/55 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Tutup pratinjau kartu lirik"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pt-4 pb-3 flex items-center justify-center bg-[#0d0d0f]">
          <div
            className={`relative rounded-2xl overflow-hidden border border-white/[0.09] shadow-2xl flex items-center justify-center bg-[#111113] ${
              format === "story" ? "w-[220px] sm:w-[240px] aspect-[9/16]" : "w-[280px] sm:w-[300px] aspect-square"
            }`}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={`Kartu lirik ${track.title}`}
                className="w-full h-full object-contain"
              />
            ) : (
              <Loader2 size={24} className="animate-spin text-[#42b4ec]" />
            )}
            {rendering && previewUrl && (
              <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                <Loader2 size={22} className="animate-spin text-white" />
              </div>
            )}
          </div>
        </div>

        <div className="px-5 pt-3 pb-2 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/[0.05] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setFormat("story")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  format === "story"
                    ? "bg-[#f4f2ee] text-[#111113]"
                    : "text-white/65 hover:text-white"
                }`}
              >
                <RectangleVertical size={12} />
                <span>Story 9:16</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat("square")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  format === "square"
                    ? "bg-[#f4f2ee] text-[#111113]"
                    : "text-white/65 hover:text-white"
                }`}
              >
                <Square size={12} />
                <span>Kotak 1:1</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {THEMES.map((item) => {
                const active = theme === item.id;
                const swatchBg =
                  item.id === "cover"
                    ? `linear-gradient(135deg, ${palette.accentHex}, #15161a)`
                    : item.swatch;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTheme(item.id)}
                    className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                      active
                        ? "ring-2 ring-[#f4f2ee] ring-offset-2 ring-offset-[#141416] scale-105"
                        : "opacity-75 hover:opacity-100"
                    }`}
                    style={{ background: swatchBg }}
                    aria-label={`Tema ${item.label}`}
                    title={item.label}
                  />
                );
              })}
            </div>
          </div>

          {hasTranslations && (
            <button
              type="button"
              onClick={() => setIncludeTranslation((v) => !v)}
              className={`w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                includeTranslation
                  ? "bg-[#f3c978]/15 border-[#f3c978]/35 text-[#f3c978]"
                  : "bg-white/[0.04] border-white/[0.08] text-white/65 hover:text-white"
              }`}
            >
              <Languages size={14} />
              <span>
                {includeTranslation ? "Sertakan terjemahan: Aktif" : "Sertakan terjemahan Indonesia"}
              </span>
            </button>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleShare}
              disabled={!renderedBlob || rendering || sharing}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] disabled:opacity-45 text-[#090b0e] font-semibold text-xs transition-colors active:scale-95 cursor-pointer"
            >
              {sharing ? <Loader2 size={14} className="animate-spin" /> : <Share2 size={14} />}
              <span>Bagikan</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={!renderedBlob || rendering}
              className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-45 border border-white/[0.1] text-[#f4f2ee] font-semibold text-xs transition-colors active:scale-95 cursor-pointer"
            >
              <Download size={14} />
              <span>Simpan PNG</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
