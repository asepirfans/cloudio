"use client";

const TARGET_SAMPLE_RATE = 16_000;

export function encodeWav16kMono(
  inputSamples: Float32Array,
  sourceSampleRate: number
): Uint8Array {
  const safeRate =
    Number.isFinite(sourceSampleRate) && sourceSampleRate > 0
      ? sourceSampleRate
      : TARGET_SAMPLE_RATE;

  let mono16k: Float32Array;
  if (Math.abs(safeRate - TARGET_SAMPLE_RATE) < 1) {
    mono16k = inputSamples;
  } else {
    const ratio = safeRate / TARGET_SAMPLE_RATE;
    const outLength = Math.max(1, Math.floor(inputSamples.length / ratio));
    mono16k = new Float32Array(outLength);

    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(inputSamples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += inputSamples[j];
      }
      mono16k[i] = sum / (end - start);
    }
  }

  let peak = 0;
  for (let i = 0; i < mono16k.length; i++) {
    const abs = Math.abs(mono16k[i]);
    if (abs > peak) peak = abs;
  }
  const gain = peak > 0.005 && peak < 0.35 ? Math.min(3.0, 0.85 / peak) : 1.0;

  const dataByteLength = mono16k.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < mono16k.length; i++) {
    const sample = Math.max(-1, Math.min(1, mono16k[i] * gain));
    view.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export interface MicRecordingSession {
  getWavSnapshot: () => Uint8Array;
  getDurationSeconds: () => number;
  stop: () => void;
}

export function getMicErrorMessage(err: unknown): string {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "Akses mikrofon butuh koneksi HTTPS atau localhost. Buka lewat cloudio-music.vercel.app atau localhost:3000.";
  }

  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Izin mikrofon ditolak. Aktifkan izin mikrofon untuk situs ini di pengaturan browser lalu coba lagi.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Mikrofon tidak ditemukan di perangkat ini.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Mikrofon sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.";
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "Gagal mengakses mikrofon. Pastikan browser mendukung izin mikrofon.";
}

export async function startMicRecording(options: {
  onLevel?: (level: number) => void;
  maxSeconds?: number;
} = {}): Promise<MicRecordingSession> {
  if (typeof window === "undefined") {
    throw new Error("Mikrofon hanya tersedia di browser.");
  }
  if (!window.isSecureContext) {
    throw new Error(
      "Akses mikrofon butuh koneksi HTTPS atau localhost. Buka lewat cloudio-music.vercel.app atau localhost:3000."
    );
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Browser ini belum mendukung rekaman mikrofon.");
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } else {
      throw err;
    }
  }

  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error("AudioContext tidak didukung oleh browser ini.");
  }

  const audioCtx = new AudioCtx();
  if (audioCtx.state === "suspended") {
    await audioCtx.resume().catch(() => {});
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;

  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  const maxSamples = Math.ceil((options.maxSeconds ?? 13) * audioCtx.sampleRate);
  let stopped = false;

  processor.onaudioprocess = (event) => {
    if (stopped || totalSamples >= maxSamples) return;
    const channelData = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(channelData.length);
    copy.set(channelData);
    chunks.push(copy);
    totalSamples += copy.length;
  };

  source.connect(analyser);
  analyser.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  let rafId = 0;
  const freqData = new Uint8Array(analyser.frequencyBinCount);

  const tickLevel = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(freqData);
    let sum = 0;
    for (let i = 0; i < freqData.length; i++) {
      sum += freqData[i];
    }
    const avg = sum / (freqData.length * 255);
    const normalized = Math.min(1, avg * 2.4);
    options.onLevel?.(normalized);
    rafId = window.requestAnimationFrame(tickLevel);
  };
  if (options.onLevel) {
    rafId = window.requestAnimationFrame(tickLevel);
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    try {
      processor.onaudioprocess = null;
      source.disconnect();
      analyser.disconnect();
      processor.disconnect();
      silentGain.disconnect();
    } catch {}
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
    void audioCtx.close().catch(() => {});
  };

  const getWavSnapshot = (): Uint8Array => {
    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return encodeWav16kMono(merged, audioCtx.sampleRate);
  };

  const getDurationSeconds = (): number => {
    return audioCtx.sampleRate > 0 ? totalSamples / audioCtx.sampleRate : 0;
  };

  return {
    getWavSnapshot,
    getDurationSeconds,
    stop,
  };
}
