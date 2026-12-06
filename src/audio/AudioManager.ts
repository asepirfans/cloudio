import type { Track, RepeatMode, SleepTimerMode } from "@/types/music";
import { QueueManager } from "./queue";
import { prewarmNextTrack, prewarmTrackMetadata, retainPreparedTracks, getPreparedTrackUrl, getPreparedRemoteUrl, evictPreparedBlob, evictPreparedRemoteUrl, getResolvedDuration, rememberResolvedDuration } from "./preload";
import {
  setupMediaSession,
  updateMediaMetadata,
  setMediaSessionPlaybackState,
  setMediaSessionPosition,
} from "./mediaSession";
import { audioLogger } from "./logger";
import { getSyncOfflineTrackUrl } from "@/services/offline-storage";
import { recordTrackPlay, recordTrackComplete, recordTrackSkip } from "@/services/taste-profile";

const STREAM_WAIT_MS = 30000;
const BLOB_START_WAIT_MS = 6000;
const STALLED_WAIT_MS = 10000;
const ACTIVE_STALL_WAIT_MS = 10000;
const FOREGROUND_PROGRESS_WAIT_MS = 3500;
const REMOTE_PROGRESS_WAIT_MS = 5000;
const REMOTE_NAVIGATION_COOLDOWN_MS = 450;
const MAX_RECOVERY_ATTEMPTS = 2;
const MAX_FAILED_TRACKS = 3;
const RESUME_STORAGE_KEY = "cloudbeats_playback_resume";
const BLOB_PRELOAD_ELAPSED_SEC = 15;
const BLOB_PRELOAD_REMAINING_SEC = 60;

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triplet >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? BASE64_CHARS[triplet & 63] : "=";
  }
  return out;
}

function createSilentWavDataUrl(durationSec = 1): string {
  const sampleRate = 8000;
  const numSamples = Math.max(1, Math.round(sampleRate * durationSec));
  const buf = new Uint8Array(44 + numSamples);
  const view = new DataView(buf.buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) buf[offset + i] = text.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + numSamples, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  writeAscii(36, "data");
  view.setUint32(40, numSamples, true);
  buf.fill(0x80, 44);
  return `data:audio/wav;base64,${encodeBase64(buf)}`;
}

const SILENT_AUDIO = createSilentWavDataUrl(1);
declare global {
  interface Window {
    __cloudbeats_audio__?: HTMLAudioElement;
  }
}

export interface AudioManagerStoreSync {
  setState: (state: Partial<any>) => void;
  getState: () => any;
}

export class AudioManager {
  private static instance: AudioManager | null = null;

  private audio!: HTMLAudioElement;

  private queue: QueueManager;

  private currentTrack: Track | null = null;

  private isTransitioning: boolean = false;
  private playbackGeneration = 0;
  private resolvedDuration: number | null = null;
  private durationRequest: AbortController | null = null;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private completedGeneration = -1;
  private hasStartedCurrentTrack = false;
  private hasRecordedListen = false;
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteProgressTimer: ReturnType<typeof setTimeout> | null = null;
  private foregroundProgressTimer: ReturnType<typeof setTimeout> | null = null;
  private recoveryAttempts = 0;
  private recommendationRequest: AbortController | null = null;
  private lastPrewarmTime = 0;
  private consecutiveFailures = 0;
  private playRequest = 0;
  private recoveryDeadline = 0;
  private lastProgressTime = 0;
  private observedPosition = 0;
  private positionChangedAt = 0;
  private nextRecommendationAt = 0;
  private shouldBePlaying: boolean = false;
  private pendingSeekTime: number | null = null;
  private lastResumeSaveTime: number = 0;
  private lastSyncedSecond: number = -1;
  private lastRemoteNavigationAt = 0;
  private hasTriggeredNextBlob = false;
  private isAwaitingReplenishAdvance = false;
  private micRecordingActive = false;
  private sleepTimerMode: SleepTimerMode = "off";
  private sleepTimerEndsAt: number | null = null;
  private sleepTimerInterval: ReturnType<typeof setInterval> | null = null;
  private sleepFadeBaseVolume: number | null = null;

  private storeSync: AudioManagerStoreSync | null = null;

  private constructor() {
    this.queue = new QueueManager();

    if (typeof window !== "undefined") {
      this.initBrowserAudio();
    } else {
      this.audio = null as any;
    }
  }

  private initBrowserAudio() {
    if (typeof window === "undefined") return;
    if (this.audio) return;

    if (window.__cloudbeats_audio__) {
      this.audio = window.__cloudbeats_audio__;
    } else {
      const isInsecureHttp = window.location?.protocol === "http:";
      if (isInsecureHttp && typeof document !== "undefined" && typeof document.createElement === "function") {
        const el = document.createElement("video");
        el.preload = "auto";
        el.setAttribute("playsinline", "true");
        el.setAttribute("webkit-playsinline", "true");
        el.setAttribute("x-webkit-airplay", "allow");
        el.style.cssText = "position:fixed;width:0;height:0;opacity:0;pointer-events:none;";
        el.setAttribute("aria-hidden", "true");
        this.audio = el as unknown as HTMLAudioElement;
      } else if (typeof document !== "undefined" && typeof document.createElement === "function") {
        const el = document.createElement("audio");
        el.preload = "auto";
        el.setAttribute("playsinline", "true");
        el.setAttribute("webkit-playsinline", "true");
        el.setAttribute("x-webkit-airplay", "allow");
        el.style.cssText = "position:fixed;width:0;height:0;opacity:0;pointer-events:none;";
        el.setAttribute("aria-hidden", "true");
        this.audio = el;
      } else {
        this.audio = new Audio();
      }
      window.__cloudbeats_audio__ = this.audio;
    }

    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "playback";
    } catch {  }

    this.attachToDOM();
    this.bindAudioEvents();
    this.bindLifecycleEvents();
    this.bindUserGestureUnlock();
    this.setupMediaSessionHandlers();
  }

  public static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager();
    }
    return AudioManager.instance;
  }

  public getAudioElement(): HTMLAudioElement {
    if (!this.audio && typeof window !== "undefined") {
      this.initBrowserAudio();
    }
    return this.audio;
  }

  public setStoreSync(sync: AudioManagerStoreSync) {
    this.storeSync = sync;
  }

  private syncStore(partialState: Record<string, any>) {
    if (this.storeSync) {
      this.storeSync.setState(partialState);
    }
  }

  private attachToDOM() {
    if (typeof document !== "undefined" && document.body && !document.body.contains(this.audio)) {
      this.audio.style.cssText = "position:fixed;width:0;height:0;opacity:0;pointer-events:none;";
      this.audio.setAttribute("aria-hidden", "true");
      document.body.appendChild(this.audio);
    }
  }

  private bindAudioEvents() {
    this.audio.addEventListener("play", () => {
      this.rebindMediaSessionActions();
    });

    this.audio.addEventListener("playing", () => {
      if (!this.shouldBePlaying) return;
      this.hasStartedCurrentTrack = true;
      this.resetProgressObservation();
      this.trace("media.playing");
      this.scheduleEndCheck();
      this.clearRecoveryTimer();
      this.syncStore({ isPlaying: true, status: "PLAYING", isBuffering: false });
      setMediaSessionPlaybackState("playing");
      setMediaSessionPosition(this.audio.currentTime, this.getEffectiveDuration(), 1);
      this.rebindMediaSessionActions();
      this.saveResumeState(true);
      this.prepareNextTrack();
    });

    this.audio.addEventListener("pause", () => {
      if (this.isTransitioning) return;

      if (this.shouldBePlaying) {
        if (this.audio.ended) {
          this.handleTrackEnded();
          return;
        }
        if (!this.hasStartedCurrentTrack && this.audio.readyState < 2) return;
        this.trace("media.unexpected-pause");
        this.scheduleRecovery();
      }
      if (!this.shouldBePlaying) {
        audioLogger.log(`Track paused: ${this.currentTrack?.id}`);
        this.syncStore({ isPlaying: false, status: "PAUSED" });
        setMediaSessionPlaybackState("paused");
        this.saveResumeState(true);
      }
    });

    this.audio.addEventListener("timeupdate", () => {
      if (this.isTransitioning || !this.currentTrack || (this.audio.src && this.audio.src.startsWith("data:audio"))) return;
      if (this.checkTrackBoundary("timeupdate")) return;
      if (this.pendingSeekTime !== null) {
        if (
          Math.abs(this.audio.currentTime - this.pendingSeekTime) <= 1.5 ||
          this.audio.currentTime >= this.pendingSeekTime
        ) {
          this.pendingSeekTime = null;
        } else {
          return;
        }
      }

      const curTime = this.audio.currentTime;
      const effectiveDuration = this.getEffectiveDuration();

      if (this.shouldBePlaying && !this.audio.paused && this.audio.readyState >= 3 && curTime > this.lastProgressTime) {
        this.clearRecoveryTimer();
        if (curTime >= 2) this.consecutiveFailures = 0;
      }
      this.lastProgressTime = curTime;
      if (this.shouldBePlaying && Date.now() - this.lastPrewarmTime > 15000) {
        this.lastPrewarmTime = Date.now();
        this.prepareNextTrack();
      }

      if (
        !this.hasRecordedListen &&
        this.hasStartedCurrentTrack &&
        this.shouldBePlaying &&
        !this.audio.paused &&
        curTime >= 25 &&
        this.currentTrack
      ) {
        this.hasRecordedListen = true;
        recordTrackPlay(this.currentTrack);
      }

      if (this.shouldBePlaying && !this.hasTriggeredNextBlob && this.shouldPreloadNextBlob()) {
        this.hasTriggeredNextBlob = true;
        this.prepareNextTrack(true);
      }

      this.syncStore({ currentTime: curTime });
      this.saveResumeState(false);

      if (Math.floor(curTime) !== this.lastSyncedSecond) {
        this.lastSyncedSecond = Math.floor(curTime);
        setMediaSessionPosition(curTime, effectiveDuration, this.audio.playbackRate || 1);
      }
    });

    this.audio.addEventListener("durationchange", () => {
      this.trace("media.durationchange");
      this.scheduleEndCheck();
      const trackDur = this.resolvedDuration || this.currentTrack?.duration;
      if (trackDur && trackDur > 0) {
        this.syncStore({ duration: trackDur });
        setMediaSessionPosition(this.audio.currentTime, trackDur);
        return;
      }

      if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
        this.syncStore({ duration: this.audio.duration });
        setMediaSessionPosition(this.audio.currentTime, this.audio.duration);
      }
    });

    this.audio.addEventListener("waiting", () => {
      if (!this.shouldBePlaying) return;
      this.trace("media.waiting");
      this.syncStore({ isBuffering: true, isPlaying: false, status: "BUFFERING" });
      this.keepMediaSessionActive();
      setMediaSessionPosition(this.audio.currentTime, this.getEffectiveDuration(), 1);
      const isBlob = this.audio.src.startsWith("blob:");
      this.scheduleRecovery(
        isBlob ? BLOB_START_WAIT_MS : (this.hasStartedCurrentTrack ? STALLED_WAIT_MS : STREAM_WAIT_MS)
      );
    });

    this.audio.addEventListener("loadedmetadata", () => {
      if (this.pendingSeekTime !== null) {
        try { this.audio.currentTime = this.pendingSeekTime; } catch {  }
      }
      this.trace("media.metadata");
    });

    this.audio.addEventListener("canplay", () => {
      if (this.pendingSeekTime !== null && Math.abs(this.audio.currentTime - this.pendingSeekTime) > 1.5) {
        try { this.audio.currentTime = this.pendingSeekTime; } catch {}
      }
      if (this.shouldBePlaying && this.audio.paused) this.requestPlay();
    });

    this.audio.addEventListener("stalled", () => {
      this.trace("media.stalled");
      if (this.shouldBePlaying) this.keepMediaSessionActive();
      const isBlob = this.audio.src.startsWith("blob:");
      this.scheduleRecovery(
        isBlob ? BLOB_START_WAIT_MS : (this.hasStartedCurrentTrack ? STALLED_WAIT_MS : STREAM_WAIT_MS)
      );
    });

    this.audio.addEventListener("ended", () => {
      this.trace("media.ended-event");
      if (this.audio.ended) this.handleTrackEnded();
    });
    this.audio.addEventListener("seeking", () => {
      this.resetProgressObservation();
      this.trace("media.seeking");
      this.clearEndTimer();
    });
    this.audio.addEventListener("seeked", () => {
      this.resetProgressObservation();
      this.trace("media.seeked");
      if (!this.checkTrackBoundary("seeked")) this.scheduleEndCheck();
    });
    this.audio.addEventListener("ratechange", () => this.scheduleEndCheck());

    this.audio.addEventListener("error", () => {
      if (!this.audio.src || this.audio.src === "" || this.audio.src === window.location.href || this.audio.src.startsWith("data:audio")) {
        return;
      }
      const code = this.audio.error?.code;

      if (!code || code === 1) {
        return;
      }

      this.trace("media.error", { code });

      if (this.shouldBePlaying) this.recoverPlayback();
    });
  }

  private bindLifecycleEvents() {
    window.addEventListener("beforeunload", () => this.saveResumeState(true));
    window.addEventListener("pagehide", () => this.saveResumeState(true));
    window.addEventListener("pageshow", (event) => {
      if (event.persisted || this.shouldBePlaying) {
        this.reconcileBackgroundState();
      }
    });
    window.addEventListener("focus", () => {
      if (this.shouldBePlaying) {
        this.reconcileBackgroundState();
      }
    });
    window.addEventListener("online", () => {
      if (this.shouldBePlaying && this.currentTrack && (this.audio.paused || this.audio.readyState < 3 || this.audio.error)) {
        this.trace("network.online-recover");
        this.recoveryAttempts = 0;
        this.recoverPlayback();
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        audioLogger.log("visibility = hidden");
        this.clearForegroundProgressTimer();
        this.saveResumeState(true);
        if (this.shouldBePlaying && this.currentTrack) {
          this.hasTriggeredNextBlob = true;
          this.prepareNextTrack(true);
        }
      } else if (document.visibilityState === "visible") {
        audioLogger.log("visibility = visible");
        this.reconcileBackgroundState();
      }
    });
  }

  private ensureAudioSessionPlayback() {
    if (this.micRecordingActive) return;
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session && session.type !== "playback") {
        session.type = "playback";
      }
    } catch {}
  }

  public setMicRecordingActive(active: boolean) {
    this.micRecordingActive = active;
    if (active && this.shouldBePlaying) {
      this.pause();
    }
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (!session) return;
      if (active) {
        session.type = "auto";
        session.type = "play-and-record";
      } else {
        session.type = "playback";
      }
    } catch {}
  }

  private bindUserGestureUnlock() {
    const unlock = () => {
      this.ensureAudioSessionPlayback();
      if (this.shouldBePlaying && this.audio.paused && this.currentTrack) {
        this.requestPlay();
      }
    };
    window.addEventListener("touchend", unlock, { passive: true });
    window.addEventListener("click", unlock, { passive: true });
  }

  private setupMediaSessionHandlers() {
    setupMediaSession({
      onPlay: () => {
        this.play();
        this.scheduleRemoteProgressCheck();
      },
      onPause: () => this.pause(),
      onNext: () => this.handleRemoteNavigation("next"),
      onPrevious: () => this.handleRemoteNavigation("previous"),
      onSeekTo: (time, fastSeek) => this.seek(time, fastSeek),
      onSeekForward: (offset) => {
        const cur = this.audio.currentTime;
        const dur = this.getEffectiveDuration();
        this.seek(Math.min(dur, cur + offset));
      },
      onSeekBackward: (offset) => {
        const cur = this.audio.currentTime;
        this.seek(Math.max(0, cur - offset));
      },
      onStop: () => this.pause(),
    });
  }

  private rebindMediaSessionActions() {
    this.setupMediaSessionHandlers();
  }

  private keepMediaSessionActive() {
    if (!this.shouldBePlaying) return;
    setMediaSessionPlaybackState("playing");
    this.rebindMediaSessionActions();
  }

  private handleRemoteNavigation(direction: "next" | "previous") {
    const now = Date.now();
    if (now - this.lastRemoteNavigationAt < REMOTE_NAVIGATION_COOLDOWN_MS) {
      this.trace("remote.navigation-suppressed", { direction });
      return;
    }
    this.lastRemoteNavigationAt = now;
    this.trace(direction === "next" ? "remote.next" : "remote.previous");
    if (direction === "next") this.next();
    else this.previous();
  }

  public play(track?: Track) {
    this.trace("control.play");
    this.consecutiveFailures = 0;
    if (track) {
      this.currentTrack = track;
      this.queue.setQueue([track], 0);
      this.loadAndPlayCurrentTrack();
      return;
    }
    if (!this.currentTrack) {
      this.restoreResumeState();
    }
    if (!this.currentTrack) return;
    this.shouldBePlaying = true;
    this.recoveryAttempts = 0;
    const currentSrc = this.audio?.src || "";
    const hasAudioSrc = Boolean(
      currentSrc &&
      (typeof window === "undefined" || currentSrc !== window.location?.href) &&
      !currentSrc.startsWith("data:audio")
    );
    if (!hasAudioSrc || this.audio.error) {
      const storeTime = Number(this.storeSync?.getState?.()?.currentTime) || 0;
      const resumeSeek = this.pendingSeekTime ?? (storeTime > 1 ? storeTime : null);
      this.loadAndPlayCurrentTrack(Boolean(this.audio.error), resumeSeek);
      return;
    }
    this.requestPlay();
    this.scheduleRecovery();
  }

  public pause() {
    this.trace("control.pause");
    this.clearEndTimer();
    this.clearRemoteProgressTimer();
    this.clearForegroundProgressTimer();
    this.shouldBePlaying = false;
    this.audio.loop = false;
    this.playRequest++;
    this.cancelPendingRecommendations();
    this.clearRecoveryTimer();
    this.audio.pause();
    this.syncStore({ isPlaying: false, isBuffering: false, status: "PAUSED" });
    setMediaSessionPlaybackState("paused");
    setMediaSessionPosition(this.audio.currentTime, this.getEffectiveDuration(), 0);
  }

  public resume() {
    this.play();
  }

  public seek(time: number, fastSeek = false) {
    if (!Number.isFinite(time)) return;
    try {
      const targetTime = Math.max(0, this.resolvedDuration ? Math.min(time, this.resolvedDuration) : time);
      this.clearEndTimer();
      this.trace("control.seek", { targetTime });
      const currentSrc = this.audio?.src || "";
      const hasAudioSrc = Boolean(
        currentSrc &&
        (typeof window === "undefined" || currentSrc !== window.location?.href) &&
        !currentSrc.startsWith("data:audio")
      );
      if (!hasAudioSrc) {
        this.pendingSeekTime = targetTime;
      } else if (fastSeek && "fastSeek" in this.audio && typeof (this.audio as any).fastSeek === "function") {
        (this.audio as any).fastSeek(targetTime);
      } else {
        this.audio.currentTime = targetTime;
      }
      this.syncStore({ currentTime: targetTime });
      this.scheduleEndCheck();
      setMediaSessionPosition(
        targetTime,
        this.getEffectiveDuration(),
        this.audio.paused ? 0 : (this.audio.playbackRate || 1)
      );
    } catch (e) {
      audioLogger.warn("Seek error:", e);
    }
  }

  public next() {
    this.trace("control.next");
    if (!this.currentTrack) {
      this.restoreResumeState();
    }
    if (
      this.currentTrack &&
      this.hasStartedCurrentTrack &&
      !this.hasRecordedListen &&
      this.audio.currentTime > 0.5 &&
      this.audio.currentTime < 15
    ) {
      recordTrackSkip(this.currentTrack, this.audio.currentTime);
    }
    this.consecutiveFailures = 0;
    this.playNext(true);
  }

  public previous() {
    this.trace("control.previous");
    if (!this.currentTrack) {
      this.restoreResumeState();
    }
    this.cancelPendingRecommendations();
    this.consecutiveFailures = 0;
    this.playPrevious();
  }

  private handleTrackEnded() {
    if (!this.shouldBePlaying || this.isTransitioning || this.completedGeneration === this.playbackGeneration) return;
    this.completedGeneration = this.playbackGeneration;
    this.clearEndTimer();
    if (this.currentTrack) {
      recordTrackComplete(this.currentTrack);
    }
    this.trace("media.ended");
    this.clearRecoveryTimer();
    try { localStorage.removeItem(RESUME_STORAGE_KEY); } catch {}
    if (this.sleepTimerMode === "track") {
      this.clearSleepTimer();
      this.shouldBePlaying = false;
      this.audio.pause();
      this.syncStore({ isPlaying: false, isBuffering: false, status: "PAUSED" });
      setMediaSessionPlaybackState("paused");
      this.storeSync?.getState?.()?.showQueueToast?.("Sleep timer selesai di akhir lagu");
      return;
    }
    if (this.queue.getRepeatMode() === "track" && this.currentTrack) {
      this.audio.currentTime = 0;
      this.completedGeneration = -1;
      this.scheduleEndCheck();
      this.requestPlay();
      this.scheduleRecovery();
      return;
    }
    this.playNext();
  }

  private playNext(skipRepeat = false) {
    this.clearEndTimer();
    this.playRequest++;
    this.clearRecoveryTimer();
    const nextTrack = this.queue.advance(skipRepeat);

    if (!nextTrack) {
      if (this.queue.isAutoplay() && this.currentTrack) {
        void this.handleAutoplayQueueReplenish();
        return;
      }

      audioLogger.log("Queue ended, no further tracks");
      this.shouldBePlaying = false;
      this.audio.pause();
      this.syncStore({ isPlaying: false, isBuffering: false, status: "ENDED" });
      setMediaSessionPlaybackState("none");
      return;
    }

    const prevTrackId = this.currentTrack?.id || "none";
    audioLogger.log(`Transitioning ${prevTrackId} -> ${nextTrack.id}`);

    this.currentTrack = nextTrack;

    this.loadAndPlayCurrentTrack();
  }

  private playPrevious() {
    if (this.audio.currentTime > 3 && !this.audio.paused && this.audio.readyState >= 3 && !this.audio.error) {
      this.audio.currentTime = 0;
      this.syncStore({ currentTime: 0 });
      this.scheduleEndCheck();
      this.shouldBePlaying = true;
      this.recoveryAttempts = 0;
      this.scheduleRecovery();
      this.requestPlay();
      return;
    }

    const prevTrack = this.queue.retreat();
    if (!prevTrack) return;

    this.currentTrack = prevTrack;
    this.loadAndPlayCurrentTrack();
  }

  private loadAndPlayCurrentTrack(forceRefresh = false, initialSeekTime: number | null = null) {
    if (!this.currentTrack) return;

    this.audio.loop = false;
    this.clearRemoteProgressTimer();
    this.clearForegroundProgressTimer();
    const track = this.currentTrack;
    this.clearEndTimer();
    this.durationRequest?.abort();
    this.resolvedDuration = getResolvedDuration(track.id);
    this.hasStartedCurrentTrack = false;
    this.hasRecordedListen = false;
    this.resetProgressObservation();
    ++this.playbackGeneration;
    this.playRequest++;
    this.lastProgressTime = 0;
    this.clearRecoveryTimer();
    this.recoveryAttempts = 0;
    this.pendingSeekTime =
      initialSeekTime !== null && Number.isFinite(initialSeekTime) && initialSeekTime > 0
        ? initialSeekTime
        : null;
    this.lastSyncedSecond = -1;
    this.shouldBePlaying = true;
    this.hasTriggeredNextBlob = false;

    updateMediaMetadata(track);
    setMediaSessionPlaybackState(this.shouldBePlaying ? "playing" : "paused");
    if (track.duration && track.duration > 0) {
      setMediaSessionPosition(this.pendingSeekTime ?? 0, track.duration, this.shouldBePlaying ? 1 : 0);
    }

    this.syncStore({
      currentTrack: track,
      currentIndex: this.queue.getCurrentIndex(),
      queue: this.queue.getRawQueue(),
      duration: track.duration || 0,
      currentTime: this.pendingSeekTime ?? 0,
      status: "LOADING",
      isBuffering: true,
      isPlaying: false,
      priorityQueueCount: this.queue.getPriorityQueueCount(),
    });

    const streamUrl = this.getStreamUrl(track, forceRefresh);
    this.isTransitioning = true;
    try {
      this.audio.src = streamUrl;
      this.audio.load();
    } finally {
      this.isTransitioning = false;
    }
    this.trace("track.load", { forceRefresh, isBlob: streamUrl.startsWith("blob:") });
    void this.resolveCurrentDuration();

    this.requestPlay();
    this.scheduleRecovery(streamUrl.startsWith("blob:") ? BLOB_START_WAIT_MS : STREAM_WAIT_MS);
    this.prepareNextTrack();
  }

  private requestPlay() {
    if (!this.shouldBePlaying || !this.currentTrack) return;
    this.ensureAudioSessionPlayback();
    if (this.audio.muted) {
      this.audio.muted = false;
      this.syncStore({ isMuted: false });
    }
    const generation = this.playbackGeneration;
    const request = ++this.playRequest;
    this.trace("play.request");
    try {
      void this.audio.play().then(() => {
        if (generation !== this.playbackGeneration || request !== this.playRequest || !this.shouldBePlaying) return;
        this.hasStartedCurrentTrack = true;
        this.trace("play.resolved");
        this.scheduleEndCheck();
        this.clearRecoveryTimer();
        this.syncStore({ isPlaying: true, status: "PLAYING", isBuffering: false });
        setMediaSessionPlaybackState("playing");
        setMediaSessionPosition(this.audio.currentTime, this.getEffectiveDuration(), 1);
        this.prepareNextTrack();
      }).catch((error) => {
        if (generation !== this.playbackGeneration || request !== this.playRequest || !this.shouldBePlaying) return;
        const name = error?.name || "Error";
        this.trace("play.rejected", { name });
        if (name === "NotAllowedError" && typeof document !== "undefined" && document.visibilityState === "visible") {
          this.syncStore({ isPlaying: false, isBuffering: false, status: "PAUSED" });
          setMediaSessionPlaybackState("paused");
          return;
        }
        this.syncStore({ isPlaying: false, isBuffering: true, status: "BUFFERING" });
        this.scheduleRecovery(this.audio.src.startsWith("blob:") ? BLOB_START_WAIT_MS : STALLED_WAIT_MS);
      });
    } catch (error) {
      audioLogger.warn("play.exception", error);
      this.scheduleRecovery();
    }
  }

  public setQueue(tracks: Track[], startIndex: number = 0) {
    this.cancelPendingRecommendations();
    this.consecutiveFailures = 0;
    this.queue.setQueue(tracks, startIndex);
    const track = this.queue.getCurrentTrack();
    if (track) {
      this.currentTrack = track;
      this.loadAndPlayCurrentTrack();
    }
  }

  public async playSmartQueue(track: Track) {
    this.nextRecommendationAt = 0;
    this.setQueue([track], 0);
    if (!this.recommendationRequest) await this.replenishAutoplayQueue(false);
  }

  public addToQueue(track: Track) {
    this.queue.addToQueue(track);
    this.hasTriggeredNextBlob = false;
    this.syncStore({ queue: this.queue.getRawQueue() });
    this.prepareNextTrack();
  }

  public playNextInQueue(track: Track) {
    this.queue.playNext(track);
    this.hasTriggeredNextBlob = false;
    this.syncStore({
      queue: this.queue.getRawQueue(),
      priorityQueueCount: this.queue.getPriorityQueueCount(),
    });
    this.prepareNextTrack();
  }

  public removeFromQueue(index: number) {
    this.queue.removeFromQueue(index);
    this.hasTriggeredNextBlob = false;
    this.syncStore({
      queue: this.queue.getRawQueue(),
      currentIndex: this.queue.getCurrentIndex(),
      priorityQueueCount: this.queue.getPriorityQueueCount(),
    });
    this.prepareNextTrack();
  }

  public moveQueueTrack(fromIndex: number, toIndex: number) {
    this.queue.moveTrack(fromIndex, toIndex);
    this.hasTriggeredNextBlob = false;
    this.syncStore({
      queue: this.queue.getRawQueue(),
      currentIndex: this.queue.getCurrentIndex(),
    });
    this.prepareNextTrack();
  }

  public clearQueue() {
    this.queue.clearQueue(true);
    this.hasTriggeredNextBlob = false;
    this.syncStore({
      queue: this.queue.getRawQueue(),
      currentIndex: this.queue.getCurrentIndex(),
      priorityQueueCount: 0,
    });
    this.prepareNextTrack();
  }

  public setShuffle(shuffle: boolean) {
    this.queue.setShuffle(shuffle);
    this.hasTriggeredNextBlob = false;
    this.syncStore({
      shuffle: this.queue.isShuffle(),
      currentIndex: this.queue.getCurrentIndex(),
    });
    this.prepareNextTrack();
  }

  public setRepeatMode(mode: RepeatMode) {
    this.queue.setRepeatMode(mode);
    this.hasTriggeredNextBlob = false;
    this.syncStore({ repeatMode: mode });
    this.prepareNextTrack();
  }

  public setAutoplay(autoplay: boolean) {
    this.queue.setAutoplay(autoplay);
    this.syncStore({ autoplay });
  }

  public setVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, volume));
    if (this.sleepFadeBaseVolume !== null) {
      this.sleepFadeBaseVolume = clamped;
    }
    this.audio.volume = clamped;
    this.syncStore({ volume: clamped, isMuted: clamped === 0 });
  }

  private clearSleepTimer(restoreVolume = true) {
    if (this.sleepTimerInterval !== null) {
      clearInterval(this.sleepTimerInterval);
      this.sleepTimerInterval = null;
    }
    if (restoreVolume && this.sleepFadeBaseVolume !== null && this.audio) {
      this.audio.volume = this.sleepFadeBaseVolume;
    }
    this.sleepFadeBaseVolume = null;
    this.sleepTimerMode = "off";
    this.sleepTimerEndsAt = null;
    this.syncStore({ sleepTimerMode: "off", sleepTimerEndsAt: null });
  }

  public setSleepTimer(option: number | "track" | null) {
    this.clearSleepTimer(true);
    if (option === null) {
      return;
    }
    if (option === "track") {
      this.sleepTimerMode = "track";
      this.sleepTimerEndsAt = null;
      this.syncStore({ sleepTimerMode: "track", sleepTimerEndsAt: null });
      return;
    }
    if (!Number.isFinite(option) || option <= 0) return;
    const endsAt = Date.now() + Math.round(option * 60 * 1000);
    this.sleepTimerMode = "duration";
    this.sleepTimerEndsAt = endsAt;
    this.syncStore({ sleepTimerMode: "duration", sleepTimerEndsAt: endsAt });
    this.sleepTimerInterval = setInterval(() => {
      if (!this.sleepTimerEndsAt || this.sleepTimerMode !== "duration") {
        this.clearSleepTimer(true);
        return;
      }
      const remaining = this.sleepTimerEndsAt - Date.now();
      if (remaining <= 0) {
        const restoreVol = this.sleepFadeBaseVolume ?? this.audio?.volume ?? 0.8;
        this.clearSleepTimer(false);
        this.pause();
        if (this.audio) {
          this.audio.volume = restoreVol;
        }
        this.storeSync?.getState?.()?.showQueueToast?.("Sleep timer selesai — pemutaran dijeda");
        return;
      }
      if (remaining <= 10_000 && this.audio && this.shouldBePlaying && !this.audio.paused) {
        if (this.sleepFadeBaseVolume === null) {
          this.sleepFadeBaseVolume = this.audio.volume;
        }
        const ratio = Math.max(0, Math.min(1, remaining / 10_000));
        this.audio.volume = Math.max(0, Math.min(1, this.sleepFadeBaseVolume * ratio));
      }
    }, 250);
  }

  public setMuted(muted: boolean) {
    this.audio.muted = muted;
    this.syncStore({ isMuted: muted });
  }

  private shouldPreloadNextBlob(): boolean {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return true;
    }
    const curTime = this.audio?.currentTime || 0;
    if (curTime >= BLOB_PRELOAD_ELAPSED_SEC) return true;
    const dur = this.getEffectiveDuration();
    if (dur > 0 && dur - curTime <= BLOB_PRELOAD_REMAINING_SEC) return true;
    return false;
  }

  public prepareNextTrack(forceBlob = false) {
    const upcoming = this.queue.getUpcomingTracks(2);
    retainPreparedTracks(
      [
        ...(this.currentTrack ? [this.currentTrack.id] : []),
        ...upcoming.map(track => track.id),
      ],
      [
        ...(this.currentTrack ? [this.currentTrack.id] : []),
        ...(upcoming[0] ? [upcoming[0].id] : []),
      ]
    );
    if (upcoming[0]) {
      if (forceBlob || this.shouldPreloadNextBlob()) {
        void prewarmNextTrack(upcoming[0]);
      } else {
        void prewarmTrackMetadata(upcoming[0]);
      }
    }
    if (upcoming[1]) void prewarmTrackMetadata(upcoming[1]);
    const remaining = this.queue.getTracks().length - this.queue.getCurrentIndex();
    if (this.queue.isAutoplay() && remaining <= 5 && !this.recommendationRequest) {
      if (remaining <= 2 || Date.now() >= this.nextRecommendationAt) {
        void this.replenishAutoplayQueue(false);
      }
    }
  }

  private handleAutoplayQueueReplenish() {
    this.isAwaitingReplenishAdvance = true;
    this.shouldBePlaying = true;
    this.clearRecoveryTimer();
    this.isTransitioning = true;
    try {
      this.audio.src = SILENT_AUDIO;
      this.audio.loop = true;
      void this.audio.play().catch(() => {});
    } catch {} finally {
      this.isTransitioning = false;
    }
    setMediaSessionPlaybackState("playing");
    this.syncStore({ status: "LOADING", isPlaying: false, isBuffering: true });
    if (!this.recommendationRequest) {
      void this.replenishAutoplayQueue(true);
    }
  }

  private async replenishAutoplayQueue(advanceWhenReady = false) {
    if (!this.currentTrack || this.recommendationRequest) return;
    if (advanceWhenReady) this.isAwaitingReplenishAdvance = true;
    const controller = new AbortController();
    this.recommendationRequest = controller;
    this.nextRecommendationAt = Date.now() + 15000;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    const seed = this.queue.getTracks().at(-1) || this.currentTrack;
    try {
      const response = await fetch(`/api/recommendations?trackId=${encodeURIComponent(seed.id)}&artist=${encodeURIComponent(seed.artist)}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Recommendations HTTP ${response.status}`);
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (Array.isArray(data.tracks) && data.tracks.length > 0) {
        this.queue.appendTracks(data.tracks);
        this.syncStore({ queue: this.queue.getRawQueue() });
      }
      if (this.isAwaitingReplenishAdvance && this.shouldBePlaying) {
        this.isAwaitingReplenishAdvance = false;
        const next = this.queue.advance(true);
        if (next) {
          this.currentTrack = next;
          this.loadAndPlayCurrentTrack();
          return;
        }
      } else {
        this.prepareNextTrack();
        return;
      }
    } catch (error) {
      audioLogger.warn("recommendations.failed", error);
    } finally {
      clearTimeout(timeout);
      if (this.recommendationRequest === controller) this.recommendationRequest = null;
    }
    if (this.isAwaitingReplenishAdvance && this.shouldBePlaying && (!controller.signal.aborted || timedOut)) {
      this.isAwaitingReplenishAdvance = false;
      this.shouldBePlaying = false;
      this.audio.loop = false;
      this.audio.pause();
      this.syncStore({ isPlaying: false, isBuffering: false, status: "ENDED" });
      setMediaSessionPlaybackState("none");
    }
  }

  private reconcileBackgroundState() {
    const isEnded = this.audio.ended;
    const isPaused = this.audio.paused;
    const dur = this.getEffectiveDuration();
    const curTime = this.audio.currentTime;

    this.trace("visibility.resume");
    if (this.checkTrackBoundary("foreground")) return;
    this.scheduleEndCheck();
    if (this.recommendationRequest && this.audio.ended) return;

    const isPlayingMidTrack = !isPaused && this.audio.readyState >= 3 && (dur === 0 || curTime < dur - 1.5);
    if (isPlayingMidTrack) {
      this.syncStore({
        currentTime: curTime,
        duration: dur,
        isPlaying: true,
        status: "PLAYING",
      });
      if (this.shouldBePlaying) {
        this.scheduleForegroundProgressCheck();
      }
      return;
    }

    const trackFinished = isEnded;

    if (trackFinished && isPaused && this.shouldBePlaying && !this.isTransitioning) {
      audioLogger.log("recovering queue transition");
      this.handleTrackEnded();
      return;
    }

    if (this.shouldBePlaying && !trackFinished) {
      if (this.audio.paused) this.requestPlay();
      if (this.recoveryDeadline && Date.now() >= this.recoveryDeadline) this.recoverPlayback();
      else this.scheduleRecovery();
      return;
    }

    this.syncStore({
      currentTime: curTime,
      duration: dur,
      isPlaying: !isPaused,
      status: isPaused ? (this.shouldBePlaying ? "BUFFERING" : "PAUSED") : "PLAYING",
    });
  }

  private cancelPendingRecommendations() {
    this.isAwaitingReplenishAdvance = false;
    if (!this.recommendationRequest) return;
    this.recommendationRequest.abort();
    this.recommendationRequest = null;
  }

  private clearRecoveryTimer() {
    if (this.recoveryTimer !== null) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    this.recoveryDeadline = 0;
  }

  private clearRemoteProgressTimer() {
    if (this.remoteProgressTimer !== null) clearTimeout(this.remoteProgressTimer);
    this.remoteProgressTimer = null;
  }

  private clearForegroundProgressTimer() {
    if (this.foregroundProgressTimer !== null) clearTimeout(this.foregroundProgressTimer);
    this.foregroundProgressTimer = null;
  }

  private scheduleForegroundProgressCheck() {
    this.clearForegroundProgressTimer();
    if (!this.shouldBePlaying || !this.currentTrack || this.audio.seeking) return;
    const generation = this.playbackGeneration;
    const snapshot = this.audio.currentTime;
    this.foregroundProgressTimer = setTimeout(() => {
      this.foregroundProgressTimer = null;
      if (generation !== this.playbackGeneration || !this.shouldBePlaying || this.audio.seeking) return;
      if (Math.abs(this.audio.currentTime - snapshot) >= 0.05) return;
      if (this.checkTrackBoundary("foreground-watchdog")) return;
      this.trace("foreground.progress-stuck", { position: snapshot });
      this.recoverPlayback();
    }, FOREGROUND_PROGRESS_WAIT_MS);
  }

  private scheduleRemoteProgressCheck() {
    this.clearRemoteProgressTimer();
    if (!this.shouldBePlaying || !this.currentTrack) return;
    const generation = this.playbackGeneration;
    const position = this.audio.currentTime;
    this.remoteProgressTimer = setTimeout(() => {
      this.remoteProgressTimer = null;
      if (generation !== this.playbackGeneration || !this.shouldBePlaying) return;
      if (!this.audio.paused && this.audio.currentTime > position + 0.05) return;
      if (!this.hasStartedCurrentTrack && position === 0) return;
      this.trace("remote.progress-stuck", { position });
      this.recoverPlayback();
    }, REMOTE_PROGRESS_WAIT_MS);
  }

  private scheduleRecovery(delay = STREAM_WAIT_MS) {
    if (!this.shouldBePlaying) return;
    const nextDeadline = Date.now() + delay;
    if (this.recoveryTimer !== null) {
      if (this.recoveryDeadline <= nextDeadline) return;
      clearTimeout(this.recoveryTimer);
      this.recoveryTimer = null;
    }
    const generation = this.playbackGeneration;
    this.recoveryDeadline = nextDeadline;
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = null;
      if (generation === this.playbackGeneration) this.recoverPlayback();
    }, delay);
  }

  private recoverPlayback() {
    if (!this.currentTrack || !this.shouldBePlaying || (this.audio.src && this.audio.src.startsWith("data:audio"))) return;
    this.clearRecoveryTimer();
    this.clearForegroundProgressTimer();
    if (this.checkTrackBoundary("recovery")) return;
    this.trace("recovery.start", { attempt: this.recoveryAttempts, srcIsBlob: this.audio.src.startsWith("blob:") });
    if (this.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
      this.consecutiveFailures++;
      this.trace("recovery.exhausted", { failures: this.consecutiveFailures });
      const next = this.queue.getNextTrack();
      if (this.consecutiveFailures < MAX_FAILED_TRACKS && next && next.id !== this.currentTrack.id) {
        this.playNext(true);
        return;
      }
      this.shouldBePlaying = false;
      this.clearEndTimer();
      this.playRequest++;
      this.audio.pause();
      this.syncStore({ isPlaying: false, isBuffering: false, status: "ERROR" });
      setMediaSessionPlaybackState("paused");
      return;
    }
    this.recoveryAttempts++;
    const position = this.audio.currentTime;
    const wasBlob = this.audio.src.startsWith("blob:");
    this.playRequest++;
    this.pendingSeekTime = Number.isFinite(position) && position > 0 ? position : null;
    this.hasStartedCurrentTrack = false;
    this.clearEndTimer();

    if (wasBlob) {
      evictPreparedBlob(this.currentTrack.id);
    }
    if (this.recoveryAttempts >= 2) {
      evictPreparedBlob(this.currentTrack.id);
      evictPreparedRemoteUrl(this.currentTrack.id);
    }

    const offlineUrl = getSyncOfflineTrackUrl(this.currentTrack.id);
    let targetUrl: string;
    if (offlineUrl && offlineUrl !== this.audio.src) {
      targetUrl = offlineUrl;
    } else if (wasBlob && this.recoveryAttempts === 1) {
      targetUrl = getPreparedRemoteUrl(this.currentTrack.id) || this.getStreamUrl(this.currentTrack, true);
    } else {
      evictPreparedRemoteUrl(this.currentTrack.id);
      targetUrl = this.getStreamUrl(this.currentTrack, true);
    }

    this.isTransitioning = true;
    try {
      this.audio.src = targetUrl;
      this.audio.load();
    } finally {
      this.isTransitioning = false;
    }
    this.resetProgressObservation();
    this.syncStore({ isPlaying: false, isBuffering: true, status: "BUFFERING" });
    this.keepMediaSessionActive();
    this.requestPlay();
    this.scheduleRecovery(targetUrl.startsWith("blob:") ? BLOB_START_WAIT_MS : STREAM_WAIT_MS);
    if (offlineUrl && targetUrl === offlineUrl) this.scheduleRemoteProgressCheck();
  }

  private async resolveCurrentDuration() {
    const track = this.currentTrack;
    if (!track || this.resolvedDuration || track.provider !== "ytm") return;
    const generation = this.playbackGeneration;
    const controller = new AbortController();
    this.durationRequest = controller;
    try {
      const response = await fetch(`/api/resolve/${encodeURIComponent(track.id)}`, {
        method: "POST", cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
      });
      if (!response.ok) return;
      const data = await response.json();
      if (controller.signal.aborted || generation !== this.playbackGeneration || data.status !== "warmed" || data.trackId !== track.id) return;
      rememberResolvedDuration(track.id, data.duration);
      this.resolvedDuration = getResolvedDuration(track.id);
      this.trace("duration.resolved");
      if (this.resolvedDuration) {
        this.syncStore({ duration: this.resolvedDuration });
        this.scheduleEndCheck();
      }
    } catch (error) {
      if (!controller.signal.aborted) audioLogger.warn("duration.resolve-failed", error);
    } finally {
      if (this.durationRequest === controller) this.durationRequest = null;
    }
  }

  private clearEndTimer() {
    if (this.endTimer !== null) clearTimeout(this.endTimer);
    this.endTimer = null;
  }

  private checkTrackBoundary(trigger: string): boolean {
    if (!this.shouldBePlaying || !this.hasStartedCurrentTrack || this.isTransitioning || this.audio.seeking || this.pendingSeekTime !== null) return false;
    if (this.completedGeneration === this.playbackGeneration) return true;
    const overrun = this.resolvedDuration !== null && Number.isFinite(this.audio.currentTime)
      && this.audio.currentTime >= this.resolvedDuration + 2;
    const idleMs = this.observeProgress();
    const duration = this.resolvedDuration;
    const buffered = this.audio.buffered;
    const bufferedTail = duration !== null && buffered && buffered.length > 0
      && buffered.start(buffered.length - 1) <= this.audio.currentTime
      && buffered.end(buffered.length - 1) >= duration - 0.05;
    const stoppedAtTail = duration !== null && this.audio.currentTime >= duration - 0.25
      && bufferedTail && idleMs >= STALLED_WAIT_MS;
    if (!this.audio.ended && !overrun && !stoppedAtTail) return false;
    this.trace("boundary.fallback", { trigger });
    this.handleTrackEnded();
    return true;
  }

  private resetProgressObservation() {
    this.observedPosition = this.audio.currentTime;
    this.positionChangedAt = Date.now();
  }

  private observeProgress(): number {
    if (Math.abs(this.audio.currentTime - this.observedPosition) > 0.01) {
      this.resetProgressObservation();
    }
    return Date.now() - this.positionChangedAt;
  }

  private scheduleEndCheck() {
    this.clearEndTimer();
    if (!this.shouldBePlaying || !this.hasStartedCurrentTrack || this.audio.seeking || this.completedGeneration === this.playbackGeneration) return;
    const generation = this.playbackGeneration;
    const rate = this.audio.playbackRate > 0 ? this.audio.playbackRate : 1;
    const remainingMs = this.resolvedDuration
      ? (this.resolvedDuration + 2 - this.audio.currentTime) * 1000 / rate : 5000;
    this.endTimer = setTimeout(() => {
      this.endTimer = null;
      if (generation !== this.playbackGeneration) return;
      if (this.checkTrackBoundary("timer")) return;
      if (this.observeProgress() >= ACTIVE_STALL_WAIT_MS) {
        this.recoverPlayback();
        return;
      }
      this.scheduleEndCheck();
    }, Math.max(500, Math.min(5000, remainingMs)));
  }

  private trace(event: string, details: Record<string, unknown> = {}) {
    audioLogger.log(event, {
      trackId: this.currentTrack?.id, generation: this.playbackGeneration,
      time: this.audio?.currentTime, readyState: this.audio?.readyState,
      networkState: this.audio?.networkState, paused: this.audio?.paused,
      intendedPlaying: this.shouldBePlaying, ...details,
      nativeDuration: Number.isFinite(this.audio?.duration) ? this.audio.duration : null,
      resolvedDuration: this.resolvedDuration, catalogDuration: this.currentTrack?.duration,
      ended: this.audio?.ended, seeking: this.audio?.seeking, playbackRate: this.audio?.playbackRate,
    });
  }

  public saveResumeState(force = false) {
    if (typeof window === "undefined" || !this.currentTrack) return;

    const now = Date.now();
    if (!force && now - this.lastResumeSaveTime < 1000) return;
    this.lastResumeSaveTime = now;

    const curTime = this.audio.currentTime;
    const dur = this.getEffectiveDuration();

    if (dur > 0 && curTime >= dur - 1) {
      try {
        localStorage.removeItem(RESUME_STORAGE_KEY);
      } catch {}
      return;
    }

    try {
      localStorage.setItem(
        RESUME_STORAGE_KEY,
        JSON.stringify({
          trackId: this.currentTrack.id,
          currentTime: curTime,
          duration: dur,
          isPlaying: this.shouldBePlaying,
          savedAt: now,
        })
      );
    } catch {}
  }

  public restoreResumeState() {
    if (typeof window === "undefined") return;

    try {
      const storeState = this.storeSync?.getState?.();
      if (!this.currentTrack && storeState?.currentTrack) {
        const persistedTrack: Track = storeState.currentTrack;
        const persistedQueue: Track[] =
          Array.isArray(storeState.queue) && storeState.queue.length > 0
            ? storeState.queue
            : [persistedTrack];
        let startIndex =
          typeof storeState.currentIndex === "number" &&
          storeState.currentIndex >= 0 &&
          storeState.currentIndex < persistedQueue.length
            ? storeState.currentIndex
            : persistedQueue.findIndex((t) => t.id === persistedTrack.id);
        if (startIndex < 0 || persistedQueue[startIndex]?.id !== persistedTrack.id) {
          const foundIdx = persistedQueue.findIndex((t) => t.id === persistedTrack.id);
          startIndex = foundIdx !== -1 ? foundIdx : 0;
        }

        this.queue.setQueue(persistedQueue, startIndex);
        if (typeof storeState.shuffle === "boolean") this.queue.setShuffle(storeState.shuffle);
        if (storeState.repeatMode) this.queue.setRepeatMode(storeState.repeatMode);
        if (typeof storeState.autoplay === "boolean") this.queue.setAutoplay(storeState.autoplay);
        if (typeof storeState.volume === "number" && Number.isFinite(storeState.volume)) {
          this.audio.volume = Math.max(0, Math.min(1, storeState.volume));
        }
        if (typeof storeState.isMuted === "boolean") {
          this.audio.muted = storeState.isMuted;
        }
        this.currentTrack = this.queue.getCurrentTrack() || persistedTrack;
      }

      const raw = localStorage.getItem(RESUME_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !saved.trackId) return;
      if (this.currentTrack && saved.trackId !== this.currentTrack.id) return;

      const resumeTime = Number(saved.currentTime) || 0;
      const resumeDur = Number(saved.duration) || 0;

      if (resumeTime > 1 && (!resumeDur || resumeTime < resumeDur - 2)) {
        this.pendingSeekTime = resumeTime;
        this.syncStore({ currentTime: resumeTime, duration: resumeDur });

        const applySeek = () => {
          if (this.pendingSeekTime !== null && this.pendingSeekTime > 0) {
            try {
              this.audio.currentTime = this.pendingSeekTime;
            } catch {}
          }
        };

        if (this.audio.readyState >= 1) {
          applySeek();
        } else {
          this.audio.addEventListener("loadedmetadata", applySeek, { once: true });
          this.audio.addEventListener("canplay", applySeek, { once: true });
        }
      }
    } catch (e) {
      audioLogger.warn("Error restoring resume state:", e);
    }
  }

  private getEffectiveDuration(): number {
    if (this.resolvedDuration) return this.resolvedDuration;
    if (this.currentTrack?.duration && this.currentTrack.duration > 0) {
      return this.currentTrack.duration;
    }
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      return this.audio.duration;
    }
    return 0;
  }

  private getStreamUrl(track: Track, forceRefresh = false): string {
    const offlineUrl = forceRefresh ? null : getSyncOfflineTrackUrl(track.id);
    if (offlineUrl) {
      return offlineUrl;
    }
    if (track.stream?.url && track.stream.url.startsWith("/stream-vault/stream?vault=")) {
      return track.stream.url;
    }
    const preparedUrl = forceRefresh ? null : getPreparedTrackUrl(track.id);
    if (preparedUrl) {
      return preparedUrl;
    }

    const parts = track.id.split(":");
    const providerTrackId = parts.length > 1 ? parts.slice(1).join(":") : track.id;
    return `/stream-vault/stream?id=${encodeURIComponent(providerTrackId)}${forceRefresh ? `&refresh=1&_r=${Date.now()}` : ""}`;
  }
}

export const audioManager = AudioManager.getInstance();
