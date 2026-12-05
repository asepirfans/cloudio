"use client";

import type { Track } from "@/types/music";
import { getDirectStreamUrl } from "@/audio/preload";
import { getOfflineTrackBlob } from "@/services/offline-storage";

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const MAX_COVER_BYTES = 1_500_000;
const MAX_CHUNKS = 64;
const CHUNK_SIZE = 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;
const SAFE_AUDIO_MIME_REGEX = /^(?:audio\/[a-z0-9.+-]+|video\/mp4|application\/octet-stream)$/;
const SAFE_IMAGE_MIME_REGEX = /^image\/(?:jpeg|jpg|png|webp)$/;

export function sanitizeMp3Filename(artist: string, title: string): string {
  const combined = artist && title ? `${artist} - ${title}` : title || artist || "cloudio-track";
  const cleaned =
    combined
      .replace(/[\u0000-\u001f\u007f/\\<>:"|?*]+/g, " ")
      .replace(/\.{2,}/g, " ")
      .replace(/^[\s.]+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "cloudio-track";
  return `${cleaned}.mp3`;
}

function encodeSynchsafe32(value: number): [number, number, number, number] {
  return [
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ];
}

function encodeUint32BE(value: number): [number, number, number, number] {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function encodeAscii(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0x7f;
  }
  return bytes;
}

function encodeUtf16LeWithBom(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function buildTextFrame(frameId: string, text: string): Uint8Array {
  const encodedText = encodeUtf16LeWithBom(text);
  const payloadSize = 1 + encodedText.byteLength;
  const frame = new Uint8Array(10 + payloadSize);
  frame.set(encodeAscii(frameId), 0);
  frame.set(encodeUint32BE(payloadSize), 4);
  frame[8] = 0;
  frame[9] = 0;
  frame[10] = 0x01;
  frame.set(encodedText, 11);
  return frame;
}

function buildApicFrame(imageBytes: Uint8Array, mimeType: string): Uint8Array {
  const mimeAscii = encodeAscii(mimeType);
  const payloadSize = 1 + mimeAscii.byteLength + 1 + 1 + 1 + imageBytes.byteLength;
  const frame = new Uint8Array(10 + payloadSize);
  frame.set(encodeAscii("APIC"), 0);
  frame.set(encodeUint32BE(payloadSize), 4);
  frame[8] = 0;
  frame[9] = 0;

  let offset = 10;
  frame[offset++] = 0x00;
  frame.set(mimeAscii, offset);
  offset += mimeAscii.byteLength;
  frame[offset++] = 0x00;
  frame[offset++] = 0x03;
  frame[offset++] = 0x00;
  frame.set(imageBytes, offset);
  return frame;
}

export function buildId3v23Tag(meta: {
  title?: string;
  artist?: string;
  album?: string;
  coverBytes?: Uint8Array | null;
  coverMime?: string;
}): Uint8Array {
  const frames: Uint8Array[] = [];
  if (meta.title?.trim()) frames.push(buildTextFrame("TIT2", meta.title.trim()));
  if (meta.artist?.trim()) frames.push(buildTextFrame("TPE1", meta.artist.trim()));
  if (meta.album?.trim()) frames.push(buildTextFrame("TALB", meta.album.trim()));
  if (meta.coverBytes && meta.coverBytes.byteLength > 0 && meta.coverBytes.byteLength <= MAX_COVER_BYTES) {
    const safeMime =
      meta.coverMime && SAFE_IMAGE_MIME_REGEX.test(meta.coverMime.toLowerCase())
        ? meta.coverMime.toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : meta.coverMime.toLowerCase()
        : "image/jpeg";
    frames.push(buildApicFrame(meta.coverBytes, safeMime));
  }

  if (frames.length === 0) return new Uint8Array(0);

  const bodySize = frames.reduce((sum, f) => sum + f.byteLength, 0);
  const tag = new Uint8Array(10 + bodySize);
  tag.set(encodeAscii("ID3"), 0);
  tag[3] = 0x03;
  tag[4] = 0x00;
  tag[5] = 0x00;
  tag.set(encodeSynchsafe32(bodySize), 6);

  let offset = 10;
  for (const frame of frames) {
    tag.set(frame, offset);
    offset += frame.byteLength;
  }
  return tag;
}

function parseContentRange(header: string | null): { start: number; end: number; total: number } | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(total)) return null;
  if (start < 0 || end < start || total <= end) return null;
  return { start, end, total };
}

function normalizeAudioMime(raw: string | null): string | null {
  const mime = (raw || "").split(";")[0].trim().toLowerCase();
  if (!mime) return "audio/mp4";
  return SAFE_AUDIO_MIME_REGEX.test(mime) ? mime : null;
}

async function fetchSourceAudioBuffer(
  track: Track,
  onProgress?: (ratio: number) => void
): Promise<{ buffer: ArrayBuffer; mimeType: string }> {
  const offlineBlob = await getOfflineTrackBlob(track.id);
  if (offlineBlob && offlineBlob.size > 0 && offlineBlob.size <= MAX_AUDIO_BYTES) {
    onProgress?.(1);
    return {
      buffer: await offlineBlob.arrayBuffer(),
      mimeType: normalizeAudioMime(offlineBlob.type) || "audio/mp4",
    };
  }

  const streamUrl = await getDirectStreamUrl(track);
  const probeRes = await fetch(streamUrl, {
    headers: { Range: "bytes=0-0" },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!probeRes.ok && probeRes.status !== 206) {
    await probeRes.body?.cancel();
    throw new Error(`Gagal mengunduh audio (HTTP ${probeRes.status})`);
  }

  const contentType = normalizeAudioMime(probeRes.headers.get("content-type"));
  if (!contentType) {
    await probeRes.body?.cancel();
    throw new Error("Tipe konten audio tidak valid");
  }

  const parsedRange =
    probeRes.status === 206 ? parseContentRange(probeRes.headers.get("content-range")) : null;
  await probeRes.body?.cancel();

  if (parsedRange) {
    if (parsedRange.total > MAX_AUDIO_BYTES) {
      throw new Error("Ukuran file audio melebihi batas 50 MB");
    }
    const totalBytes = parsedRange.total;
    const combined = new Uint8Array(totalBytes);
    let written = 0;
    let chunkCount = 0;

    for (let start = 0; start < totalBytes; start += CHUNK_SIZE) {
      if (++chunkCount > MAX_CHUNKS) {
        throw new Error("Jumlah potongan audio melebihi batas");
      }
      const end = Math.min(start + CHUNK_SIZE - 1, totalBytes - 1);
      const expectedLen = end - start + 1;
      const chunkRes = await fetch(streamUrl, {
        headers: { Range: `bytes=${start}-${end}` },
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (chunkRes.status !== 206) {
        await chunkRes.body?.cancel();
        throw new Error(`Gagal mengunduh bagian lagu (HTTP ${chunkRes.status})`);
      }
      const part = new Uint8Array(await chunkRes.arrayBuffer());
      if (part.byteLength !== expectedLen) {
        throw new Error("Potongan audio tidak lengkap");
      }
      combined.set(part, written);
      written += part.byteLength;
      onProgress?.(written / totalBytes);
    }

    return { buffer: combined.buffer, mimeType: contentType };
  }

  const directRes = await fetch(streamUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS * 2),
  });
  if (!directRes.ok) {
    await directRes.body?.cancel();
    throw new Error(`Gagal mengunduh audio (HTTP ${directRes.status})`);
  }
  const directMime = normalizeAudioMime(directRes.headers.get("content-type")) || "audio/mp4";
  const expectedLength = Number(directRes.headers.get("content-length")) || 0;
  if (expectedLength > MAX_AUDIO_BYTES) {
    await directRes.body?.cancel();
    throw new Error("Ukuran file audio melebihi batas 50 MB");
  }
  const buf = await directRes.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > MAX_AUDIO_BYTES) {
    throw new Error("Ukuran data audio tidak valid");
  }
  onProgress?.(1);
  return { buffer: buf, mimeType: directMime };
}

async function fetchCoverArtBytes(
  artworkUrl?: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  if (!artworkUrl || !artworkUrl.startsWith("https://")) return null;
  try {
    const res = await fetch(artworkUrl, {
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const mime = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase();
    if (!SAFE_IMAGE_MIME_REGEX.test(mime)) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_COVER_BYTES) return null;
    return { bytes: new Uint8Array(buf), mimeType: mime };
  } catch {
    return null;
  }
}

function float32ToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

async function encodePcmToMp3(
  audioBuffer: AudioBuffer,
  kbps = 192,
  onProgress?: (ratio: number) => void
): Promise<Uint8Array[]> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");

  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const sampleRate = audioBuffer.sampleRate;
  const leftPcm = float32ToInt16(audioBuffer.getChannelData(0));
  const rightPcm = numChannels > 1 ? float32ToInt16(audioBuffer.getChannelData(1)) : undefined;

  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);
  const frameSize = 1152;
  const yieldEveryFrames = 48;
  const totalSamples = leftPcm.length;
  const chunks: Uint8Array[] = [];

  let frameCounter = 0;
  for (let offset = 0; offset < totalSamples; offset += frameSize) {
    const end = Math.min(totalSamples, offset + frameSize);
    const leftChunk = leftPcm.subarray(offset, end);
    const rightChunk = rightPcm ? rightPcm.subarray(offset, end) : undefined;

    const mp3buf = rightChunk
      ? encoder.encodeBuffer(leftChunk, rightChunk)
      : encoder.encodeBuffer(leftChunk);

    if (mp3buf.length > 0) {
      chunks.push(new Uint8Array(mp3buf.buffer, mp3buf.byteOffset, mp3buf.byteLength).slice());
    }

    frameCounter++;
    if (frameCounter % yieldEveryFrames === 0) {
      onProgress?.(Math.min(0.98, end / totalSamples));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    chunks.push(new Uint8Array(tail.buffer, tail.byteOffset, tail.byteLength).slice());
  }
  onProgress?.(1);
  return chunks;
}

export interface Mp3DownloadProgress {
  stage: "downloading" | "decoding" | "encoding" | "saving";
  percent: number;
}

export async function downloadTrackAsMp3(
  track: Track,
  onProgress?: (progress: Mp3DownloadProgress) => void
): Promise<{ filename: string; format: "mp3" | "m4a" }> {
  if (typeof window === "undefined") {
    throw new Error("Unduhan MP3 hanya tersedia di browser");
  }

  onProgress?.({ stage: "downloading", percent: 5 });

  const [source, cover] = await Promise.all([
    fetchSourceAudioBuffer(track, (r) =>
      onProgress?.({ stage: "downloading", percent: Math.round(5 + r * 35) })
    ),
    fetchCoverArtBytes(track.artworkUrl),
  ]);

  if (source.mimeType === "audio/mpeg" || source.mimeType === "audio/mp3") {
    onProgress?.({ stage: "saving", percent: 95 });
    const id3 = buildId3v23Tag({
      title: track.title,
      artist: track.artist,
      album: track.album,
      coverBytes: cover?.bytes,
      coverMime: cover?.mimeType,
    });
    const blob = new Blob([toArrayBuffer(id3), source.buffer], { type: "audio/mpeg" });
    const filename = sanitizeMp3Filename(track.artist, track.title);
    triggerBrowserDownload(blob, filename);
    onProgress?.({ stage: "saving", percent: 100 });
    return { filename, format: "mp3" };
  }

  onProgress?.({ stage: "decoding", percent: 45 });
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Browser tidak mendukung konversi MP3");
  }

  const audioCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(source.buffer.slice(0));
  } finally {
    void audioCtx.close().catch(() => {});
  }

  onProgress?.({ stage: "encoding", percent: 50 });
  const mp3Chunks = await encodePcmToMp3(decoded, 192, (r) =>
    onProgress?.({ stage: "encoding", percent: Math.round(50 + r * 45) })
  );

  onProgress?.({ stage: "saving", percent: 98 });
  const id3 = buildId3v23Tag({
    title: track.title,
    artist: track.artist,
    album: track.album,
    coverBytes: cover?.bytes,
    coverMime: cover?.mimeType,
  });

  const parts: BlobPart[] = [];
  if (id3.byteLength > 0) parts.push(toArrayBuffer(id3));
  for (const chunk of mp3Chunks) {
    parts.push(toArrayBuffer(chunk));
  }

  const mp3Blob = new Blob(parts, { type: "audio/mpeg" });
  const filename = sanitizeMp3Filename(track.artist, track.title);
  triggerBrowserDownload(mp3Blob, filename);
  onProgress?.({ stage: "saving", percent: 100 });

  return { filename, format: "mp3" };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}
