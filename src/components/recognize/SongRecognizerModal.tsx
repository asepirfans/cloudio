"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import {
  X,
  AudioLines,
  Play,
  ListPlus,
  RotateCw,
  Disc,
  AlertCircle,
  Check,
  Search,
  Mic,
  Link2,
  Loader2,
} from "lucide-react";
import {
  startMicRecording,
  getMicErrorMessage,
  type MicRecordingSession,
} from "@/services/audio-recognizer";
import {
  extractRecognizableSocialUrl,
  getSocialPlatformLabel,
} from "@/services/social-url";
import { usePlayerStore } from "@/stores/player-store";
import { playTrackDirectly, getAudio } from "@/player/audio-engine";
import { recordTrackAffinity } from "@/services/taste-profile";
import type { Track } from "@/types/music";

interface RecognizedMeta {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
}

interface RecognitionResult {
  recognized: RecognizedMeta;
  track: Track | null;
  soundTrack?: Track | null;
  alternatives: Track[];
  platform?: string;
  source?: string | null;
  sourceUrl?: string;
}

type RecognizerTab = "mic" | "link";

type RecognizerPhase =
  | "idle"
  | "listening"
  | "analyzing"
  | "listening_more"
  | "matched"
  | "no_match"
  | "error";

interface SongRecognizerModalProps {
  open: boolean;
  onClose: () => void;
}

const FIRST_WINDOW_MS = 5500;
const SECOND_WINDOW_MS = 10500;

export function SongRecognizerModal({ open, onClose }: SongRecognizerModalProps) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<RecognizerTab>("mic");
  const [linkInput, setLinkInput] = useState("");
  const [phase, setPhase] = useState<RecognizerPhase>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<RecognitionResult | null>(null);
  const [addedToQueue, setAddedToQueue] = useState(false);
  const [scanningOriginal, setScanningOriginal] = useState(false);
  const [originalScanMessage, setOriginalScanMessage] = useState<string | null>(null);

  const sessionRef = useRef<MicRecordingSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runIdRef = useRef(0);

  const { currentTrack, playNext, showQueueToast } = usePlayerStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  const stopActiveCapture = useCallback(() => {
    runIdRef.current++;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (sessionRef.current) {
      sessionRef.current.stop();
      sessionRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const recognizeSnapshot = useCallback(
    async (wavBytes: Uint8Array, controller: AbortController) => {
      const payload = new Uint8Array(wavBytes.byteLength);
      payload.set(wavBytes);
      const res = await fetch("/api/recognize", {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: payload.buffer,
        signal: controller.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mendeteksi lagu. Coba lagi ya.");
      }
      return data as {
        matched?: boolean;
        recognized?: RecognizedMeta | null;
        track?: Track | null;
        alternatives?: Track[];
      };
    },
    []
  );

  const startDetection = useCallback(async () => {
    stopActiveCapture();
    const myRunId = ++runIdRef.current;

    setResult(null);
    setErrorMessage(null);
    setAddedToQueue(false);
    setElapsedMs(0);
    setPhase("listening");

    try {
      const playerState = usePlayerStore.getState();
      if (playerState.isPlaying) {
        getAudio().pause();
        playerState.pause();
      }
    } catch {}

    let session: MicRecordingSession;
    try {
      session = await startMicRecording({
        maxSeconds: 12,
        onLevel: (lvl) => {
          if (runIdRef.current === myRunId) setAudioLevel(lvl);
        },
      });
    } catch (err) {
      if (runIdRef.current !== myRunId) return;
      setErrorMessage(getMicErrorMessage(err));
      setPhase("error");
      return;
    }

    if (runIdRef.current !== myRunId) {
      session.stop();
      return;
    }

    sessionRef.current = session;
    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      if (runIdRef.current !== myRunId) return;
      setElapsedMs(Date.now() - startedAt);
    }, 100);

    const waitMs = (ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      });

    try {
      await waitMs(FIRST_WINDOW_MS);
      if (runIdRef.current !== myRunId) return;

      setPhase("analyzing");
      const firstWav = await session.getWavSnapshot(false);
      if (runIdRef.current !== myRunId) return;
      const ctrl1 = new AbortController();
      abortRef.current = ctrl1;

      const firstRes = await recognizeSnapshot(firstWav, ctrl1);
      if (runIdRef.current !== myRunId) return;

      if (firstRes.matched && firstRes.recognized) {
        stopActiveCapture();
        setResult({
          recognized: firstRes.recognized,
          track: firstRes.track || null,
          alternatives: Array.isArray(firstRes.alternatives) ? firstRes.alternatives : [],
        });
        setPhase("matched");
        return;
      }

      setPhase("listening_more");
      const remainingMs = Math.max(1500, SECOND_WINDOW_MS - (Date.now() - startedAt));
      await waitMs(remainingMs);
      if (runIdRef.current !== myRunId) return;

      setPhase("analyzing");
      const secondWav = await session.getWavSnapshot(true);
      if (runIdRef.current !== myRunId) return;
      session.stop();
      sessionRef.current = null;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setAudioLevel(0);

      const ctrl2 = new AbortController();
      abortRef.current = ctrl2;
      const secondRes = await recognizeSnapshot(secondWav, ctrl2);
      if (runIdRef.current !== myRunId) return;

      if (secondRes.matched && secondRes.recognized) {
        setResult({
          recognized: secondRes.recognized,
          track: secondRes.track || null,
          alternatives: Array.isArray(secondRes.alternatives) ? secondRes.alternatives : [],
        });
        setPhase("matched");
      } else {
        setPhase("no_match");
      }
    } catch (err) {
      if (runIdRef.current !== myRunId) return;
      if (err instanceof Error && err.name === "AbortError") return;
      stopActiveCapture();
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Gagal mengenali lagu. Pastikan koneksi stabil lalu coba lagi."
      );
      setPhase("error");
    }
  }, [recognizeSnapshot, stopActiveCapture]);

  const startUrlDetection = useCallback(
    async (rawUrl: string, mode: "sound" | "shazam" = "sound") => {
      stopActiveCapture();
      const myRunId = ++runIdRef.current;

      const extracted = extractRecognizableSocialUrl(rawUrl);
      if (!extracted) {
        setErrorMessage(
          "Link belum didukung. Tempel link TikTok, Instagram Reels, atau YouTube/Shorts."
        );
        setPhase("error");
        return;
      }

      if (mode === "sound") {
        setResult(null);
        setErrorMessage(null);
        setOriginalScanMessage(null);
        setAddedToQueue(false);
        setPhase("analyzing");
      } else {
        setScanningOriginal(true);
        setOriginalScanMessage(null);
      }

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      try {
        const res = await fetch("/api/recognize-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: extracted.url, mode }),
          signal: ctrl.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (runIdRef.current !== myRunId) return;

        if (!res.ok) {
          throw new Error(data?.error || "Gagal memproses link tersebut.");
        }

        const nextSoundTrack: Track | null = data.soundTrack || null;
        if (mode === "sound") {
          if (data.matched && (nextSoundTrack || data.recognized)) {
            const fallbackMeta: RecognizedMeta = data.recognized || {
              title: nextSoundTrack?.title || "Sound Media",
              artist: nextSoundTrack?.artist || "Creator",
              artworkUrl: nextSoundTrack?.artworkUrl,
            };
            setResult({
              recognized: fallbackMeta,
              track: data.track || null,
              soundTrack: nextSoundTrack,
              alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
              platform: data.platform || extracted.platform,
              source: data.source || "social_sound",
              sourceUrl: extracted.url,
            });
            setPhase("matched");
          } else {
            setPhase("no_match");
          }
        } else {
          if (data.matched && data.recognized) {
            setResult((prev) => ({
              recognized: data.recognized,
              track: data.track || null,
              soundTrack: nextSoundTrack || prev?.soundTrack || null,
              alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
              platform: data.platform || extracted.platform,
              source: data.source || "shazam",
              sourceUrl: extracted.url,
            }));
            setPhase("matched");
          } else {
            setOriginalScanMessage(
              "Lagu latar asli belum ditemukan. Kamu tetap bisa memutar sound dari link ini."
            );
          }
        }
      } catch (err) {
        if (runIdRef.current !== myRunId) return;
        if (err instanceof Error && err.name === "AbortError") return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : "Gagal mendeteksi lagu dari link. Pastikan videonya publik.";
        if (mode === "shazam") {
          setOriginalScanMessage(msg);
        } else {
          setErrorMessage(msg);
          setPhase("error");
        }
      } finally {
        if (runIdRef.current === myRunId) {
          setScanningOriginal(false);
        }
      }
    },
    [stopActiveCapture]
  );

  const switchTab = useCallback(
    (tab: RecognizerTab) => {
      if (tab === activeTab) return;
      stopActiveCapture();
      setActiveTab(tab);
      setResult(null);
      setErrorMessage(null);
      setAddedToQueue(false);
      setElapsedMs(0);
      setPhase("idle");
    },
    [activeTab, stopActiveCapture]
  );

  useEffect(() => {
    if (open) {
      setActiveTab("mic");
      setLinkInput("");
      setPhase("idle");
      setResult(null);
      setErrorMessage(null);
      setElapsedMs(0);
    } else {
      stopActiveCapture();
      setPhase("idle");
      setResult(null);
      setErrorMessage(null);
      setElapsedMs(0);
    }
    return () => {
      stopActiveCapture();
    };
  }, [open, stopActiveCapture]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopActiveCapture();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose, stopActiveCapture]);

  if (!mounted || !open) return null;

  const isScanning =
    phase === "listening" || phase === "analyzing" || phase === "listening_more";

  const progressRatio = Math.min(1, elapsedMs / SECOND_WINDOW_MS);
  const ringCircumference = 2 * Math.PI * 76;
  const ringOffset = ringCircumference * (1 - progressRatio);

  const handlePlayMatched = (track: Track) => {
    recordTrackAffinity(track, 3.5);
    playTrackDirectly(track, { useSmartQueue: track.provider === "ytm" });
    showQueueToast("Memutar lagu", track.title);
    stopActiveCapture();
    onClose();
  };

  const handleQueueMatched = (track: Track) => {
    recordTrackAffinity(track, 2.5);
    if (!currentTrack) {
      playTrackDirectly(track, { useSmartQueue: track.provider === "ytm" });
      showQueueToast("Lagu mulai diputar", track.title);
    } else {
      playNext(track);
      showQueueToast("Ditambahkan ke antrean berikutnya", track.title);
    }
    setAddedToQueue(true);
    setTimeout(() => setAddedToQueue(false), 2000);
  };

  const statusHeadline =
    phase === "listening"
      ? "Mendengarkan musik..."
      : phase === "analyzing"
        ? "Mencocokkan sidik suara..."
        : phase === "listening_more"
          ? "Mendengarkan lebih dekat..."
          : phase === "matched"
            ? "Lagu Ditemukan"
            : phase === "no_match"
              ? "Lagu Belum Dikenali"
              : phase === "error"
                ? "Tidak Dapat Memulai"
                : "Siap Mendengarkan";

  const statusHint =
    phase === "listening"
      ? "Arahkan mikrofon ke sumber musik yang sedang diputar"
      : phase === "analyzing"
        ? "Mencari kecocokan di katalog musik..."
        : phase === "listening_more"
          ? "Tahan sebentar lagi supaya hasil makin akurat"
          : "";

  const displayArtwork = result?.track?.artworkUrl || result?.recognized.artworkUrl;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Deteksi Lagu"
      onClick={() => {
        stopActiveCapture();
        onClose();
      }}
    >
      <div
        className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl border border-white/[0.09] bg-[#141416] shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {phase === "matched" && displayArtwork && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
            <Image
              src={displayArtwork}
              alt=""
              fill
              className="object-cover scale-125 blur-3xl opacity-[0.14] saturate-110"
              unoptimized
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#141416]/75 via-[#141416]/90 to-[#141416]" />
          </div>
        )}

        <div className="relative z-10 flex items-center justify-between px-5 pt-4 pb-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <AudioLines size={15} />
            </div>
            <span className="text-xs font-semibold tracking-wide text-white/85">
              Deteksi Lagu
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              stopActiveCapture();
              onClose();
            }}
            className="p-2 -mr-1.5 rounded-full text-white/55 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Tutup deteksi lagu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="relative z-10 px-5 pt-2 pb-1">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-white/[0.05] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => switchTab("mic")}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeTab === "mic"
                  ? "bg-sky-400 text-black shadow-sm shadow-sky-500/20"
                  : "text-white/65 hover:text-white"
              }`}
            >
              <Mic size={13} />
              <span>Mikrofon</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab("link")}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeTab === "link"
                  ? "bg-sky-400 text-black shadow-sm shadow-sky-500/20"
                  : "text-white/65 hover:text-white"
              }`}
            >
              <Link2 size={13} />
              <span>Link TikTok / IG</span>
            </button>
          </div>
        </div>

        <div className="relative z-10 px-6 pt-3 pb-7">
          {activeTab === "link" && phase === "idle" && (
            <div className="flex flex-col items-center text-center py-4">
              <div className="w-16 h-16 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 mb-4">
                <Link2 size={28} />
              </div>
              <h3 className="text-lg font-bold text-white tracking-tight">
                Deteksi Lagu dari Link
              </h3>
              <p className="text-xs text-white/55 mt-1.5 max-w-xs leading-relaxed">
                Tempel link video TikTok, Instagram Reels, atau YouTube Shorts. Walaupun tertulis &ldquo;original sound&rdquo;, tetap bisa dikenali.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (linkInput.trim()) void startUrlDetection(linkInput.trim());
                }}
                className="w-full mt-5 space-y-3"
              >
                <input
                  type="text"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData("text");
                    if (pasted && extractRecognizableSocialUrl(pasted)) {
                      setTimeout(() => void startUrlDetection(pasted), 40);
                    }
                  }}
                  placeholder="https://vt.tiktok.com/... atau link IG Reels"
                  className="w-full px-4 py-3 rounded-xl bg-white/[0.06] border border-white/12 text-base sm:text-xs text-white placeholder-white/40 outline-none focus:border-sky-400/60 transition-colors"
                />
                <button
                  type="submit"
                  disabled={!linkInput.trim()}
                  className="w-full py-2.5 rounded-full bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-black font-semibold text-xs shadow-lg shadow-sky-500/25 active:scale-95 transition-all cursor-pointer"
                >
                  Deteksi Lagu dari Link
                </button>
              </form>
            </div>
          )}

          {activeTab === "link" && phase === "analyzing" && (
            <div className="flex flex-col items-center text-center py-8">
              <div className="w-20 h-20 rounded-full bg-sky-500/15 border border-sky-400/30 flex items-center justify-center mb-5">
                <Loader2 size={32} className="animate-spin text-sky-400" />
              </div>
              <h3 className="text-lg font-bold text-white tracking-tight">
                Mengambil Sound dari Link...
              </h3>
              <p className="text-xs text-white/55 mt-1.5 max-w-xs leading-relaxed">
                Menyiapkan audio yang dipakai di tautan tersebut agar bisa langsung diputar
              </p>
              <button
                type="button"
                onClick={() => {
                  stopActiveCapture();
                  setPhase("idle");
                }}
                className="mt-6 px-5 py-2 rounded-full text-xs font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition-all cursor-pointer"
              >
                Batal
              </button>
            </div>
          )}

          {activeTab === "mic" && phase === "idle" && (
            <div className="flex flex-col items-center text-center py-5">
              <button
                type="button"
                onClick={() => void startDetection()}
                className="group relative w-40 h-40 flex items-center justify-center mb-5 cursor-pointer touch-manipulation active:scale-95 transition-transform"
                aria-label="Mulai mendengarkan lagu"
              >
                <span className="absolute inset-1 rounded-full bg-[#42b4ec]/12 border border-[#42b4ec]/25 group-hover:scale-105 transition-transform" />
                <span className="relative w-28 h-28 rounded-full bg-[#42b4ec] group-hover:bg-[#59c0f2] shadow-[0_14px_36px_rgba(0,0,0,0.45)] flex items-center justify-center transition-colors">
                  <AudioLines size={40} className="text-[#090b0e]" strokeWidth={2.3} />
                </span>
              </button>

              <h3 className="text-lg font-bold text-white tracking-tight">
                Ketuk untuk Mendengarkan
              </h3>
              <p className="text-xs text-white/55 mt-1.5 max-w-xs leading-relaxed">
                Dekatkan HP ke sumber musik yang sedang diputar. Cloudio akan mengenali judul lagu dalam beberapa detik.
              </p>
            </div>
          )}

          {activeTab === "mic" && isScanning && (
            <div className="flex flex-col items-center text-center py-4">
              <div className="relative w-48 h-48 flex items-center justify-center mb-6">
                <div
                  className="absolute inset-2 rounded-full bg-sky-400/15 border border-sky-400/25 transition-transform duration-100 ease-out"
                  style={{
                    transform: `scale(${1 + audioLevel * 0.35})`,
                    opacity: 0.35 + audioLevel * 0.55,
                  }}
                />
                <div
                  className="absolute inset-6 rounded-full bg-sky-400/20 blur-xl transition-transform duration-100 ease-out"
                  style={{
                    transform: `scale(${0.95 + audioLevel * 0.4})`,
                  }}
                />

                <svg
                  className="absolute inset-0 w-full h-full -rotate-90"
                  viewBox="0 0 176 176"
                  aria-hidden="true"
                >
                  <circle
                    cx="88"
                    cy="88"
                    r="76"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="88"
                    cy="88"
                    r="76"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-[stroke-dashoffset] duration-150"
                  />
                </svg>

                <div
                  className="relative w-28 h-28 rounded-full bg-[#42b4ec] shadow-[0_14px_36px_rgba(0,0,0,0.45)] flex items-center justify-center transition-transform duration-100"
                  style={{
                    transform: `scale(${1 + audioLevel * 0.08})`,
                  }}
                >
                  <AudioLines size={40} className="text-[#090b0e]" strokeWidth={2.3} />
                </div>
              </div>

              <h3 className="text-lg font-bold text-white tracking-tight">
                {statusHeadline}
              </h3>
              <p className="text-xs text-white/55 mt-1.5 max-w-xs leading-relaxed">
                {statusHint}
              </p>

              <p className="text-[11px] font-mono text-sky-400/80 mt-3 tabular-nums">
                {(elapsedMs / 1000).toFixed(1)} detik
              </p>

              <button
                type="button"
                onClick={() => {
                  stopActiveCapture();
                  onClose();
                }}
                className="mt-6 px-5 py-2 rounded-full text-xs font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition-all cursor-pointer active:scale-95"
              >
                Batal
              </button>
            </div>
          )}

          {phase === "matched" && result && (() => {
            const isSocialSoundFirst = result.source === "social_sound" && Boolean(result.soundTrack);
            const activeTrack = isSocialSoundFirst
              ? result.soundTrack!
              : result.track || result.soundTrack || null;
            const titleText = isSocialSoundFirst
              ? result.soundTrack!.title
              : result.recognized.title;
            const artistText = isSocialSoundFirst
              ? result.soundTrack!.artist
              : result.recognized.artist;
            const modalArtwork = isSocialSoundFirst
              ? result.soundTrack!.artworkUrl || result.recognized.artworkUrl
              : displayArtwork;

            return (
              <div className="flex flex-col items-center text-center pt-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[11px] font-semibold uppercase tracking-wider mb-4">
                  <Check size={12} strokeWidth={2.8} />
                  <span>
                    {isSocialSoundFirst && result.platform
                      ? `Sound dari ${getSocialPlatformLabel(result.platform)}`
                      : result.platform
                      ? `Lagu Asli dari ${getSocialPlatformLabel(result.platform)}`
                      : "Lagu Ditemukan"}
                  </span>
                </span>

                <div className="w-40 h-40 rounded-2xl overflow-hidden shadow-2xl border border-white/15 bg-white/5 mb-4">
                  {modalArtwork ? (
                    <Image
                      src={modalArtwork}
                      alt={titleText}
                      width={160}
                      height={160}
                      className="w-full h-full object-cover"
                      unoptimized
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/25">
                      <Disc size={44} />
                    </div>
                  )}
                </div>

                <h3 className="text-xl font-bold text-white tracking-tight line-clamp-2">
                  {titleText}
                </h3>
                <p className="text-sm font-medium text-sky-300 mt-1 line-clamp-1">
                  {artistText}
                </p>
                {!isSocialSoundFirst && result.recognized.album && (
                  <p className="text-xs text-white/45 mt-0.5 line-clamp-1">
                    {result.recognized.album}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-6 w-full">
                  {activeTrack ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePlayMatched(activeTrack)}
                        className="flex-1 min-w-[150px] flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] text-[#090b0e] font-semibold text-sm active:scale-95 transition-all cursor-pointer"
                      >
                        <Play size={16} className="fill-current" />
                        <span>{isSocialSoundFirst ? "Putar Sound Ini" : "Putar Sekarang"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQueueMatched(activeTrack)}
                        className={`flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
                          addedToQueue
                            ? "bg-sky-500/20 border-sky-400/40 text-sky-300"
                            : "bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-white"
                        }`}
                      >
                        {addedToQueue ? <Check size={14} /> : <ListPlus size={15} />}
                        <span>{addedToQueue ? "Masuk Antrean" : "Antrean"}</span>
                      </button>
                    </>
                  ) : (
                    <Link
                      href="/search"
                      onClick={onClose}
                      className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#42b4ec] hover:bg-[#59c0f2] text-[#090b0e] font-semibold text-sm active:scale-95 transition-all"
                    >
                      <Search size={15} />
                      <span>Cari di Cloudio</span>
                    </Link>
                  )}
                </div>

                {activeTab === "link" && isSocialSoundFirst && result.sourceUrl && (
                  <button
                    type="button"
                    disabled={scanningOriginal}
                    onClick={() => void startUrlDetection(result.sourceUrl!, "shazam")}
                    className="w-full mt-3 flex items-center justify-center gap-2 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-[#42b4ec]/35 text-[#f4f2ee] text-xs font-semibold active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {scanningOriginal ? (
                      <>
                        <Loader2 size={14} className="animate-spin text-[#42b4ec]" />
                        <span>Mencari Lagu Aslinya...</span>
                      </>
                    ) : (
                      <>
                        <AudioLines size={14} className="text-[#42b4ec]" />
                        <span>Cari Lagu Aslinya</span>
                      </>
                    )}
                  </button>
                )}

                {originalScanMessage && (
                  <p className="text-xs text-[#a6a39e] mt-3 leading-relaxed">
                    {originalScanMessage}
                  </p>
                )}

                {result.alternatives.length > 0 && (
                  <div className="w-full mt-5 pt-4 border-t border-white/[0.08] text-left">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-white/40 mb-2">
                      Hasil Terkait di Katalog
                    </p>
                    <div className="space-y-1">
                      {result.alternatives.slice(0, 2).map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => handlePlayMatched(alt)}
                          className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/[0.06] transition-colors text-left cursor-pointer group"
                        >
                          <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/5 shrink-0">
                            {alt.artworkUrl && (
                              <Image
                                src={alt.artworkUrl}
                                alt=""
                                width={36}
                                height={36}
                                className="w-full h-full object-cover"
                                unoptimized
                                referrerPolicy="no-referrer"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-white truncate group-hover:text-sky-300">
                              {alt.title}
                            </p>
                            <p className="text-[11px] text-white/45 truncate">
                              {alt.artist}
                            </p>
                          </div>
                          <Play size={13} className="text-white/40 group-hover:text-sky-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === "link") {
                      setResult(null);
                      setLinkInput("");
                      setOriginalScanMessage(null);
                      setPhase("idle");
                    } else {
                      void startDetection();
                    }
                  }}
                  className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-white/55 hover:text-sky-300 transition-colors cursor-pointer"
                >
                  <RotateCw size={13} />
                  <span>{activeTab === "link" ? "Tempel Link Lain" : "Deteksi Lagu Lain"}</span>
                </button>
              </div>
            );
          })()}

          {(phase === "no_match" || phase === "error") && (
            <div className="flex flex-col items-center text-center py-5">
              <div className="w-16 h-16 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-sky-400/80 mb-4">
                {phase === "error" ? <AlertCircle size={28} /> : <AudioLines size={28} />}
              </div>
              <h3 className="text-lg font-bold text-white tracking-tight">
                {statusHeadline}
              </h3>
              <p className="text-xs text-white/55 mt-2 max-w-xs leading-relaxed">
                {phase === "error"
                  ? errorMessage
                  : "Suara lagu mungkin terlalu pelan atau tertutup kebisingan. Coba dekatkan perangkat ke speaker lalu coba lagi."}
              </p>

              <div className="flex items-center gap-2.5 mt-6">
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === "link") {
                      if (linkInput.trim()) void startUrlDetection(linkInput.trim());
                      else setPhase("idle");
                    } else {
                      void startDetection();
                    }
                  }}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-sky-400 hover:bg-sky-300 text-black font-semibold text-xs shadow-lg shadow-sky-500/25 active:scale-95 transition-all cursor-pointer"
                >
                  <RotateCw size={14} />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopActiveCapture();
                    onClose();
                  }}
                  className="px-4 py-2.5 rounded-full text-xs font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition-all cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
