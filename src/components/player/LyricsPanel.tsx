"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import {
  X,
  Mic2,
  Languages,
  Loader2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Search,
  Share2,
  Check,
} from "lucide-react";
import { usePlayerStore } from "@/stores/player-store";
import { SeekBar } from "./SeekBar";
import { LyricShareModal } from "./LyricShareModal";
import type { Lyrics, RepeatMode } from "@/types/music";

interface LyricsPanelProps {
  onClose?: () => void;
  embedded?: boolean;
  headerLeft?: React.ReactNode;
}

export function LyricsPanel({ onClose, embedded = false, headerLeft }: LyricsPanelProps) {
  const {
    currentTrack,
    currentTime,
    duration,
    isPlaying,
    isBuffering,
    shuffle,
    repeatMode,
    seek,
    next,
    previous,
    toggleShuffle,
    setRepeatMode,
  } = usePlayerStore();

  const handlePlayPause = () => {
    usePlayerStore.getState().togglePlay();
  };

  const nextRepeatMode = (current: RepeatMode): RepeatMode => {
    if (current === "off") return "queue";
    if (current === "queue") return "track";
    return "off";
  };

  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const [autoScroll, setAutoScroll] = useState(true);
  const [isUserScrolling, setIsUserScrolling] = useState(false);

  const [showTranslate, setShowTranslate] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [sourceLang, setSourceLang] = useState<string | null>(null);

  const [manualQuery, setManualQuery] = useState("");
  const [isSearchingManual, setIsSearchingManual] = useState(false);

  const [isSelectingShare, setIsSelectingShare] = useState(false);
  const [selectedShareIndices, setSelectedShareIndices] = useState<number[]>([]);
  const [showShareModal, setShowShareModal] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const userScrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!currentTrack) return;

    let cancelled = false;
    setLoading(true);
    setError(false);
    setLyrics(null);
    setIsUserScrolling(false);
    setTranslatedLines(null);
    setSourceLang(null);
    setIsSelectingShare(false);
    setSelectedShareIndices([]);
    setShowShareModal(false);
    setManualQuery(`${currentTrack.title} ${currentTrack.artist}`);

    const videoId =
      currentTrack.providerTrackId ||
      (currentTrack.id.startsWith("ytm:") ? currentTrack.id.slice(4) : currentTrack.id);

    const params = new URLSearchParams({
      artist: currentTrack.artist,
      title: currentTrack.title,
      trackId: currentTrack.id,
      videoId: videoId,
      ...(currentTrack.duration ? { duration: String(Math.round(currentTrack.duration)) } : {}),
    });

    fetch(`/api/lyrics?${params}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          setLyrics(data.lyrics ?? null);
          setError(!data.lyrics);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualQuery.trim()) return;

    setIsSearchingManual(true);
    setLoading(true);
    setError(false);

    try {
      const videoId =
        currentTrack?.providerTrackId ||
        (currentTrack?.id?.startsWith("ytm:") ? currentTrack.id.slice(4) : currentTrack?.id || "");

      const params = new URLSearchParams({
        title: manualQuery.trim(),
        trackId: currentTrack?.id || "",
        videoId: videoId,
      });

      const res = await fetch(`/api/lyrics?${params}`);
      const data = await res.json();
      if (data.lyrics) {
        setLyrics(data.lyrics);
        setError(false);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setIsSearchingManual(false);
    }
  };

  const fetchTranslation = useCallback(async (currentLyrics: Lyrics) => {
    let lines: string[] = [];
    if (currentLyrics.synced) {
      lines = currentLyrics.synced.map((l) => l.text);
    } else if (currentLyrics.plain) {
      lines = currentLyrics.plain.split("\n");
    }

    if (lines.length === 0) return;

    setIsTranslating(true);
    try {
      const res = await fetch("/api/lyrics/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines, targetLang: "id" }),
      });

      if (res.ok) {
        const data = await res.json();
        setTranslatedLines(data.translated || []);
        setSourceLang(data.sourceLang || null);
      }
    } catch (err) {
      console.warn("[LyricsPanel] Translation request failed:", err);
    } finally {
      setIsTranslating(false);
    }
  }, []);

  useEffect(() => {
    if (showTranslate && lyrics && !translatedLines && !isTranslating) {
      fetchTranslation(lyrics);
    }
  }, [showTranslate, lyrics, translatedLines, isTranslating, fetchTranslation]);

  const handleToggleTranslate = () => {
    const next = !showTranslate;
    setShowTranslate(next);
    if (next && lyrics && !translatedLines) {
      fetchTranslation(lyrics);
    }
  };

  const currentLineIndex = lyrics?.synced
    ? lyrics.synced.reduce((acc, line, i) => {
        return currentTime >= line.time ? i : acc;
      }, 0)
    : -1;

  const scrollToActiveLine = useCallback(() => {
    if (currentLineIndex < 0) return;
    const activeEl = lineRefs.current[currentLineIndex];
    if (activeEl) {
      activeEl.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [currentLineIndex]);

  useEffect(() => {
    if (!autoScroll || isUserScrolling || currentLineIndex < 0) return;
    scrollToActiveLine();
  }, [currentLineIndex, autoScroll, isUserScrolling, scrollToActiveLine]);

  const handleScroll = () => {
    if (!autoScroll) return;

    setIsUserScrolling(true);
    if (userScrollTimeoutRef.current) {
      clearTimeout(userScrollTimeoutRef.current);
    }
    userScrollTimeoutRef.current = setTimeout(() => {
      setIsUserScrolling(false);
    }, 4000);
  };

  const plainLines = lyrics?.plain ? lyrics.plain.split("\n") : [];

  const handleStartShareSelect = () => {
    if (!lyrics) return;
    if (isSelectingShare) {
      setIsSelectingShare(false);
      setSelectedShareIndices([]);
      return;
    }
    const sourceLines = lyrics.synced
      ? lyrics.synced.map((l) => l.text)
      : plainLines;
    const initial: number[] = [];
    const startIdx = lyrics.synced && currentLineIndex >= 0 ? currentLineIndex : 0;
    for (let i = startIdx; i < sourceLines.length && initial.length < 2; i++) {
      if (sourceLines[i]?.trim()) initial.push(i);
    }
    if (initial.length === 0) {
      for (let i = 0; i < sourceLines.length && initial.length < 2; i++) {
        if (sourceLines[i]?.trim()) initial.push(i);
      }
    }
    setSelectedShareIndices(initial);
    setIsSelectingShare(true);
    setIsUserScrolling(true);
  };

  const toggleShareLine = (idx: number, text: string) => {
    if (!text.trim()) return;
    setSelectedShareIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.filter((item) => item !== idx);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), idx].sort((a, b) => a - b);
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const selectedSharePayload = (() => {
    if (!lyrics) return { lines: [] as string[], translations: [] as string[] };
    const allLines = lyrics.synced ? lyrics.synced.map((l) => l.text) : plainLines;
    const ordered = [...selectedShareIndices].sort((a, b) => a - b);
    return {
      lines: ordered.map((i) => allLines[i] || "").filter((s) => Boolean(s.trim())),
      translations: ordered.map((i) => (translatedLines ? translatedLines[i] || "" : "")),
    };
  })();

  const handleLineClick = (lineTime: number, lineIndex: number, lineText: string) => {
    if (isSelectingShare) {
      toggleShareLine(lineIndex, lineText);
      return;
    }
    seek(lineTime);
    setIsUserScrolling(false);
    if (!autoScroll) {
      setAutoScroll(true);
    }
  };

  return (
    <div className="relative flex flex-col h-full w-full max-w-full overflow-hidden bg-transparent">
      {embedded ? (
        <div className="flex items-center justify-between gap-3 shrink-0 h-14 px-5 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            {headerLeft || (
              <>
                <Mic2 size={16} className="text-[#42b4ec] shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#f4f2ee]">Lirik Sinkron</h2>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {lyrics?.source && (
              <span className="hidden xl:inline text-[11px] text-white/35 truncate max-w-[140px]">
                {lyrics.source}
              </span>
            )}
            {lyrics && (
              <>
                <button
                  type="button"
                  onClick={handleStartShareSelect}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all active:scale-95 cursor-pointer select-none ${
                    isSelectingShare
                      ? "bg-[#42b4ec] text-[#090b0e] font-semibold"
                      : "bg-white/[0.06] text-white/80 border border-white/10 hover:bg-white/[0.12] hover:text-white"
                  }`}
                  title="Bagikan kartu lirik"
                  aria-label="Bagikan kartu lirik"
                >
                  <Share2 size={13} strokeWidth={2.2} className="shrink-0" />
                  <span>{isSelectingShare ? "Pilih Lirik" : "Bagikan"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleTranslate}
                  disabled={isTranslating}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all active:scale-95 cursor-pointer select-none ${
                    showTranslate
                      ? "bg-[#f3c978] text-[#111113] font-semibold"
                      : "bg-white/[0.06] text-white/80 border border-white/10 hover:bg-white/[0.12] hover:text-white"
                  }`}
                  title={showTranslate ? "Matikan terjemahan" : "Terjemahkan ke Bahasa Indonesia"}
                  aria-label="Terjemahkan lirik ke bahasa Indonesia"
                >
                  {isTranslating ? (
                    <Loader2 size={13} className="animate-spin shrink-0" />
                  ) : (
                    <Languages size={14} strokeWidth={2.2} className="shrink-0" />
                  )}
                  <span>{showTranslate ? "Terjemahan" : "Terjemahkan"}</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="hidden lg:flex items-center justify-between mb-2 shrink-0 px-4 pt-2 pb-2 border-b border-white/5">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Lirik
            </h2>
          </div>

          {onClose && (
            <button
              onClick={onClose}
              className="touch-target p-1.5 rounded-lg transition-fast text-muted hover:text-secondary cursor-pointer"
              aria-label="Close lyrics"
            >
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {loading && (
        <div className="flex-1 flex flex-col items-center justify-center gap-2">
          <Loader2 size={24} className="animate-spin text-sky-400" />
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            Memuat lirik lagu...
          </p>
        </div>
      )}

      {!loading && error && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6 max-w-sm mx-auto animate-in fade-in duration-200">
          <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/40">
            <Mic2 size={24} aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">
              Lirik belum ditemukan otomatis
            </p>
            <p className="text-xs text-white/50 mt-1">
              Coba cari lirik secara manual dengan menyesuaikan kata kunci di bawah:
            </p>
          </div>

          <form onSubmit={handleManualSearch} className="w-full mt-2 flex gap-2">
            <input
              type="text"
              value={manualQuery}
              onChange={(e) => setManualQuery(e.target.value)}
              placeholder="e.g. Judul Lagu Artis"
              className="flex-1 bg-white/10 border border-white/20 rounded-xl px-3.5 py-2 text-xs text-white placeholder-white/40 outline-none focus:border-sky-400 transition-fast"
            />
            <button
              type="submit"
              disabled={!manualQuery.trim() || isSearchingManual}
              className="px-3.5 py-2 bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-xs rounded-xl transition-fast shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              {isSearchingManual ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Search size={13} />
              )}
              <span>Cari</span>
            </button>
          </form>
        </div>
      )}

      {!loading && lyrics && (
        <div className="relative flex-1 min-h-0 flex flex-col">
          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            className={
              embedded
                ? "flex-1 overflow-y-auto space-y-5 scroll-smooth scrollbar-hide px-7 xl:px-9 select-none"
                : "flex-1 overflow-y-auto space-y-5 sm:space-y-6 scroll-smooth scrollbar-hide px-6 sm:px-8 select-none"
            }
            style={{
              paddingTop: embedded ? "10vh" : "13vh",
              paddingBottom: embedded ? "18vh" : "20vh",
              fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", sans-serif',
              maskImage: "linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)",
              WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)",
            }}
            aria-live="polite"
            aria-label="Lyrics"
          >
            {lyrics.synced ? (
              lyrics.synced.map((line, i) => {
                const isCurrent = i === currentLineIndex;
                const isPast = i < currentLineIndex;
                const distance = Math.abs(i - currentLineIndex);
                const shouldSoftBlur = !isCurrent && !isUserScrolling && !isSelectingShare && distance >= 3;
                const translation = showTranslate && translatedLines ? translatedLines[i] : null;
                const isSelected = isSelectingShare && selectedShareIndices.includes(i);

                return (
                  <div
                    key={i}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    onClick={() => handleLineClick(line.time, i, line.text)}
                    className={`flex items-start gap-3 py-1.5 transition-all duration-300 cursor-pointer touch-manipulation ${
                      isSelectingShare
                        ? isSelected
                          ? "px-3.5 py-2.5 rounded-2xl bg-[#42b4ec]/16 border border-[#42b4ec]/45"
                          : "px-3.5 py-2.5 rounded-2xl border border-transparent hover:bg-white/[0.05]"
                        : "px-0"
                    } ${shouldSoftBlur ? "blur-[0.45px]" : "blur-0"}`}
                  >
                    {isSelectingShare && line.text.trim() && (
                      <span
                        className={`mt-1.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? "bg-[#42b4ec] border-[#42b4ec] text-[#090b0e]"
                            : "border-white/25 text-transparent"
                        }`}
                      >
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                    <div className="flex flex-col flex-1 min-w-0">
                      <p
                        className={`transition-all duration-300 tracking-tight select-none origin-left ${
                          isSelectingShare
                            ? isSelected
                              ? "text-[#f8f6f2] font-bold text-[20px] sm:text-2xl leading-[1.3]"
                              : "text-white/55 font-bold text-[19px] sm:text-xl leading-[1.32]"
                            : isCurrent
                            ? "text-[#f8f6f2] font-extrabold text-[26px] sm:text-3xl md:text-[34px] leading-[1.24] opacity-100 scale-[1.015] drop-shadow-[0_2px_14px_rgba(0,0,0,0.4)]"
                            : isPast
                            ? "text-white/32 hover:text-white/65 font-bold text-[20px] sm:text-2xl md:text-[26px] leading-[1.32]"
                            : "text-white/42 hover:text-white/75 font-bold text-[20px] sm:text-2xl md:text-[26px] leading-[1.32]"
                        }`}
                      >
                        {line.text || "\u00A0"}
                      </p>

                      {translation && (
                        <p
                          className={`transition-all duration-300 leading-normal select-none ${
                            isCurrent || isSelected
                              ? "text-[#f3c978] font-semibold text-[15px] sm:text-lg md:text-xl mt-1.5 opacity-100"
                              : "text-white/35 font-medium text-[13px] sm:text-base mt-1"
                          }`}
                        >
                          {translation}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="pt-6 pb-16 space-y-3">
                {plainLines.map((orig, idx) => {
                  const isSelected = isSelectingShare && selectedShareIndices.includes(idx);
                  return (
                    <div
                      key={idx}
                      onClick={() => isSelectingShare && toggleShareLine(idx, orig)}
                      className={`flex items-start gap-3 text-left transition-colors ${
                        isSelectingShare && orig.trim()
                          ? isSelected
                            ? "px-3.5 py-2.5 rounded-2xl bg-[#42b4ec]/16 border border-[#42b4ec]/45 cursor-pointer"
                            : "px-3.5 py-2.5 rounded-2xl border border-transparent hover:bg-white/[0.05] cursor-pointer"
                          : "py-0.5"
                      }`}
                    >
                      {isSelectingShare && orig.trim() && (
                        <span
                          className={`mt-1 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? "bg-[#42b4ec] border-[#42b4ec] text-[#090b0e]"
                              : "border-white/25 text-transparent"
                          }`}
                        >
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                      <div className="space-y-1 flex-1 min-w-0">
                        <p className={`text-xl sm:text-2xl font-bold leading-snug ${isSelectingShare && !isSelected ? "text-white/55" : "text-[#f4f2ee]"}`}>
                          {orig || "\u00A0"}
                        </p>
                        {showTranslate && translatedLines?.[idx] && (
                          <p className="text-sm sm:text-base text-[#f3c978] font-medium">
                            {translatedLines[idx]}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {isSelectingShare ? (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-2 rounded-full bg-[#18181b]/95 backdrop-blur-md border border-white/15 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150">
              <button
                type="button"
                onClick={() => {
                  setIsSelectingShare(false);
                  setSelectedShareIndices([]);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-medium text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={selectedSharePayload.lines.length === 0}
                onClick={() => setShowShareModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] disabled:opacity-40 text-[#090b0e] text-xs font-semibold transition-colors active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Share2 size={12} />
                <span>Buat Kartu ({selectedSharePayload.lines.length}/4)</span>
              </button>
            </div>
          ) : lyrics.synced && isUserScrolling && currentLineIndex >= 0 && (
            <button
              type="button"
              onClick={() => {
                setIsUserScrolling(false);
                scrollToActiveLine();
              }}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1a1a1e]/90 backdrop-blur-md border border-white/15 text-[#f4f2ee] text-xs font-semibold shadow-lg active:scale-95 transition-all cursor-pointer animate-in fade-in slide-in-from-bottom-2 duration-150"
            >
              <Mic2 size={12} className="text-[#42b4ec]" />
              <span>Ikuti Lirik</span>
            </button>
          )}
        </div>
      )}

      {!embedded && (
        <div
          className="w-full shrink-0 bg-gradient-to-t from-[#0c0c0d]/95 via-[#0c0c0d]/78 to-transparent px-5 pt-3 pb-3 transition-all z-20"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5">
            {lyrics ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleTranslate}
                  disabled={isTranslating}
                  style={{ WebkitTapHighlightColor: "transparent" }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 cursor-pointer select-none ${
                    showTranslate
                      ? "bg-[#f3c978] text-[#111113]"
                      : "bg-white/[0.08] text-white/85 border border-white/12 hover:bg-white/[0.14]"
                  }`}
                  title={showTranslate ? "Matikan terjemahan" : "Terjemahkan ke Bahasa Indonesia"}
                  aria-label="Terjemahkan lirik ke bahasa Indonesia"
                >
                  {isTranslating ? (
                    <Loader2 size={13} className="animate-spin shrink-0" />
                  ) : (
                    <Languages size={14} strokeWidth={2.2} className="shrink-0" />
                  )}
                  <span>{showTranslate ? "Terjemahan" : "Terjemahkan"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleStartShareSelect}
                  style={{ WebkitTapHighlightColor: "transparent" }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 cursor-pointer select-none ${
                    isSelectingShare
                      ? "bg-[#42b4ec] text-[#090b0e]"
                      : "bg-white/[0.08] text-white/85 border border-white/12 hover:bg-white/[0.14]"
                  }`}
                  aria-label="Bagikan kartu lirik"
                >
                  <Share2 size={13} strokeWidth={2.2} className="shrink-0" />
                  <span>{isSelectingShare ? "Pilih" : "Kartu"}</span>
                </button>
              </div>
            ) : (
              <div />
            )}

            {lyrics?.source && (
              <span className="text-[10px] text-white/40 tracking-tight font-medium select-none truncate max-w-[160px]">
                {lyrics.source}
              </span>
            )}
          </div>

          <div className="w-full mb-2">
            <SeekBar spotifyStyle showRemaining />
          </div>

          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={toggleShuffle}
              className={`p-2 rounded-full transition-colors active:scale-90 cursor-pointer ${
                shuffle ? "text-[#42b4ec]" : "text-white/40 hover:text-white"
              }`}
              aria-label="Acak antrean"
            >
              <Shuffle size={18} />
            </button>

            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={previous}
                className="p-2 rounded-full text-white/75 hover:text-white active:scale-90 transition-transform cursor-pointer"
                aria-label="Lagu sebelumnya"
              >
                <SkipBack size={21} fill="currentColor" strokeWidth={1.8} />
              </button>

              <button
                type="button"
                onClick={handlePlayPause}
                className="w-12 h-12 rounded-full bg-[#f4f2ee] text-[#101012] flex items-center justify-center shadow-lg active:scale-90 transition-transform cursor-pointer shrink-0"
                aria-label={(isPlaying || isBuffering) ? "Jeda lagu" : "Putar lagu"}
              >
                {(isPlaying || isBuffering) ? (
                  <Pause size={21} className="fill-[#101012]" strokeWidth={0} />
                ) : (
                  <Play size={21} className="fill-[#101012] ml-0.5" strokeWidth={0} />
                )}
              </button>

              <button
                type="button"
                onClick={next}
                className="p-2 rounded-full text-white/75 hover:text-white active:scale-90 transition-transform cursor-pointer"
                aria-label="Lagu berikutnya"
              >
                <SkipForward size={21} fill="currentColor" strokeWidth={1.8} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRepeatMode(nextRepeatMode(repeatMode))}
              className={`p-2 rounded-full transition-colors active:scale-90 cursor-pointer ${
                repeatMode !== "off" ? "text-[#42b4ec]" : "text-white/40 hover:text-white"
              }`}
              aria-label="Ulangi lagu"
            >
              {repeatMode === "track" ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </div>
        </div>
      )}
      {currentTrack && (
        <LyricShareModal
          open={showShareModal}
          onClose={() => {
            setShowShareModal(false);
            setIsSelectingShare(false);
          }}
          track={currentTrack}
          lines={selectedSharePayload.lines}
          translations={selectedSharePayload.translations}
          initialIncludeTranslation={showTranslate}
        />
      )}
    </div>
  );
}
