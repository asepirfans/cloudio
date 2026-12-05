"use client";

import type { Track } from "@/types/music";
import { getDirectStreamUrl } from "@/audio/preload";

export interface OfflineTrackRecord {
  id: string;
  track: Track;
  blob: Blob;
  size: number;
  mimeType: string;
  downloadedAt: number;
}

export interface OfflineTrackSummary {
  id: string;
  track: Track;
  size: number;
  downloadedAt: number;
}

const DB_NAME = "cloudbeats_offline_db";
const DB_VERSION = 1;
const STORE_NAME = "tracks";
const MAX_OFFLINE_BYTES = 50 * 1024 * 1024; // 50 MiB cap per offline track
const MAX_OFFLINE_CHUNKS = 64;
const OFFLINE_CHUNK_SIZE = 1024 * 1024; // 1 MiB chunks
const OFFLINE_FETCH_TIMEOUT_MS = 30000;
const SAFE_AUDIO_MIME_REGEX = /^(?:audio\/[a-z0-9.+-]+|video\/mp4|application\/octet-stream)$/;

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

function normalizeAudioContentType(raw: string | null): string | null {
  const mime = (raw || "").split(";")[0].trim().toLowerCase();
  if (!mime) return "audio/mp4";
  return SAFE_AUDIO_MIME_REGEX.test(mime) ? mime : null;
}

async function readBoundedAudioBlob(res: Response, mimeType: string): Promise<Blob> {
  const expectedLength = Number(res.headers.get("content-length")) || 0;
  if (expectedLength > MAX_OFFLINE_BYTES) {
    await res.body?.cancel();
    throw new Error("Ukuran file audio melebihi batas offline");
  }

  if (!res.body) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_OFFLINE_BYTES) {
      throw new Error("Ukuran data audio tidak valid");
    }
    return new Blob([buf], { type: mimeType });
  }

  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > MAX_OFFLINE_BYTES) {
        await reader.cancel();
        throw new Error("Ukuran file audio melebihi batas offline");
      }
      chunks.push(value.slice().buffer);
    }
  } finally {
    reader.releaseLock();
  }

  if (total === 0) {
    throw new Error("Data audio kosong");
  }
  return new Blob(chunks, { type: mimeType });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryUrlCache = new Map<string, string>();
const offlineTrackIds = new Set<string>();
let isInitialized = false;

function getDB(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !window.indexedDB) {
    return Promise.reject(new Error("IndexedDB is not supported"));
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("downloadedAt", "downloadedAt", { unique: false });
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        reject(request.error);
      };
    });
  }

  return dbPromise;
}

/**
 * Initialize offline storage cache into memory for instant synchronous checks.
 */
export async function initOfflineStorage(): Promise<void> {
  if (isInitialized || typeof window === "undefined") return;
  try {
    const db = await getDB();
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAllKeys();

    await new Promise<void>((resolve, reject) => {
      request.onsuccess = () => {
        const keys = request.result as string[];
        offlineTrackIds.clear();
        keys.forEach((k) => offlineTrackIds.add(k));
        isInitialized = true;
        resolve();
      };
      request.onerror = () => reject(request.error);
    });

    // Background pre-warm object URLs so playback of offline tracks is 100% synchronous
    const allRecordsReq = (await getDB()).transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    allRecordsReq.onsuccess = () => {
      const records = (allRecordsReq.result || []) as OfflineTrackRecord[];
      records.forEach((rec) => {
        if (!memoryUrlCache.has(rec.id) && rec.blob) {
          memoryUrlCache.set(rec.id, URL.createObjectURL(rec.blob));
        }
      });
    };
  } catch (err) {
    console.warn("[OfflineStorage] Failed to initialize:", err);
  }
}

/**
 * Fast synchronous check if a track is in the offline bucket.
 */
export function isTrackOffline(trackId: string): boolean {
  return offlineTrackIds.has(trackId);
}

/**
 * Synchronously get pre-warmed Object URL if track is offline and cached in memory.
 */
export function getSyncOfflineTrackUrl(trackId: string): string | null {
  return memoryUrlCache.get(trackId) || null;
}

/**
 * Get an active Object URL for a downloaded track.
 */
export async function getOfflineTrackUrl(trackId: string): Promise<string | null> {
  if (!offlineTrackIds.has(trackId)) return null;

  const cached = memoryUrlCache.get(trackId);
  if (cached) return cached;

  const blob = await getOfflineTrackBlob(trackId);
  if (!blob) return null;

  const url = URL.createObjectURL(blob);
  memoryUrlCache.set(trackId, url);
  return url;
}

/**
 * Fetch track audio blob from IndexedDB.
 */
export async function getOfflineTrackBlob(trackId: string): Promise<Blob | null> {
  try {
    const db = await getDB();
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(trackId);

    return new Promise<Blob | null>((resolve, reject) => {
      request.onsuccess = () => {
        const record = request.result as OfflineTrackRecord | undefined;
        resolve(record ? record.blob : null);
      };
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null;
  }
}

/**
 * Download a track audio stream and save it into the offline bucket.
 */
export async function saveTrackOffline(
  track: Track,
  onProgress?: (receivedBytes: number, totalBytes: number) => void
): Promise<void> {
  if (typeof window === "undefined") return;

  const streamUrl = await getDirectStreamUrl(track);
  let blob: Blob;

  try {
    // 1. Probe total size and content-type using Range bytes=0-0 to bypass YouTube throttling
    const probeRes = await fetch(streamUrl, {
      headers: { Range: "bytes=0-0" },
      cache: "no-store",
      signal: AbortSignal.timeout(OFFLINE_FETCH_TIMEOUT_MS),
    });

    if (!probeRes.ok && probeRes.status !== 206) {
      await probeRes.body?.cancel();
      throw new Error(`Gagal mengunduh audio: status ${probeRes.status}`);
    }

    const contentType = normalizeAudioContentType(probeRes.headers.get("content-type"));
    if (!contentType) {
      await probeRes.body?.cancel();
      throw new Error("Tipe konten audio tidak valid");
    }

    const parsedRange = probeRes.status === 206 ? parseContentRange(probeRes.headers.get("content-range")) : null;
    await probeRes.body?.cancel();

    if (parsedRange) {
      if (parsedRange.total > MAX_OFFLINE_BYTES) {
        throw new Error("Ukuran file audio melebihi batas 50 MB");
      }

      // Chunked range download: Bypasses YouTube content pacing (116s -> 0.7s)
      const totalBytes = parsedRange.total;
      const chunks: BlobPart[] = [];
      let downloadedBytes = 0;
      let chunkCount = 0;

      for (let start = 0; start < totalBytes; start += OFFLINE_CHUNK_SIZE) {
        if (++chunkCount > MAX_OFFLINE_CHUNKS) {
          throw new Error("Jumlah potongan audio melebihi batas");
        }
        const end = Math.min(start + OFFLINE_CHUNK_SIZE - 1, totalBytes - 1);
        const expectedLen = end - start + 1;
        const chunkRes = await fetch(streamUrl, {
          headers: { Range: `bytes=${start}-${end}` },
          cache: "no-store",
          signal: AbortSignal.timeout(OFFLINE_FETCH_TIMEOUT_MS),
        });

        if (chunkRes.status !== 206) {
          await chunkRes.body?.cancel();
          throw new Error(`Gagal mengunduh bagian lagu: status ${chunkRes.status}`);
        }

        const chunkMime = normalizeAudioContentType(chunkRes.headers.get("content-type"));
        if (!chunkMime) {
          await chunkRes.body?.cancel();
          throw new Error("Tipe konten potongan audio tidak valid");
        }

        const buffer = await chunkRes.arrayBuffer();
        if (buffer.byteLength !== expectedLen) {
          throw new Error("Potongan audio terpotong atau tidak sesuai");
        }

        downloadedBytes += buffer.byteLength;
        if (downloadedBytes > MAX_OFFLINE_BYTES) {
          throw new Error("Ukuran file audio melebihi batas 50 MB");
        }
        chunks.push(buffer);

        if (onProgress) {
          onProgress(downloadedBytes, totalBytes);
        }
      }

      blob = new Blob(chunks, { type: contentType });
    } else {
      // Fallback: direct bounded stream fetch
      const directRes = await fetch(streamUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(OFFLINE_FETCH_TIMEOUT_MS * 2),
      });
      if (!directRes.ok) {
        await directRes.body?.cancel();
        throw new Error(`Gagal mengunduh audio: status ${directRes.status}`);
      }
      const directMime = normalizeAudioContentType(directRes.headers.get("content-type"));
      if (!directMime) {
        await directRes.body?.cancel();
        throw new Error("Tipe konten audio tidak valid");
      }
      blob = await readBoundedAudioBlob(directRes, directMime);
    }
  } catch (err) {
    console.error("[saveTrackOffline] error:", err);
    throw new Error("Gagal membaca data audio stream");
  }

  const cleanTrack: Track = {
    id: String(track.id),
    title: String(track.title || "Unknown Title"),
    artist: String(track.artist || "Unknown Artist"),
    album: track.album ? String(track.album) : undefined,
    albumId: track.albumId ? String(track.albumId) : undefined,
    artworkUrl: track.artworkUrl ? String(track.artworkUrl) : undefined,
    duration: typeof track.duration === "number" ? track.duration : 0,
    provider: track.provider || "ytm",
    providerTrackId: String(track.providerTrackId || track.id),
    availability: track.availability || "PLAYABLE",
  };

  const record: OfflineTrackRecord = {
    id: track.id,
    track: cleanTrack,
    blob,
    size: blob.size,
    mimeType: blob.type || "audio/mp4",
    downloadedAt: Date.now(),
  };

  const db = await getDB();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  store.put(record);

  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => {
      offlineTrackIds.add(track.id);
      // Create and cache object url
      const url = URL.createObjectURL(blob);
      memoryUrlCache.set(track.id, url);
      notifyStorageUpdated();
      resolve();
    };
    transaction.onerror = () => reject(transaction.error);
  });
}

/**
 * Remove a track from the offline bucket.
 */
export async function removeTrackOffline(trackId: string): Promise<void> {
  try {
    const db = await getDB();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    store.delete(trackId);

    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => {
        offlineTrackIds.delete(trackId);
        const url = memoryUrlCache.get(trackId);
        if (url) {
          URL.revokeObjectURL(url);
          memoryUrlCache.delete(trackId);
        }
        notifyStorageUpdated();
        resolve();
      };
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (err) {
    console.error("[OfflineStorage] Remove failed:", err);
  }
}

/**
 * Get all offline track summaries in the bucket.
 */
export async function getAllOfflineTracks(): Promise<OfflineTrackSummary[]> {
  try {
    const db = await getDB();
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    return new Promise<OfflineTrackSummary[]>((resolve, reject) => {
      request.onsuccess = () => {
        const records = (request.result || []) as OfflineTrackRecord[];
        const summaries: OfflineTrackSummary[] = records
          .map((r) => ({
            id: r.id,
            track: r.track,
            size: r.size,
            downloadedAt: r.downloadedAt,
          }))
          .sort((a, b) => b.downloadedAt - a.downloadedAt);
        resolve(summaries);
      };
      request.onerror = () => reject(request.error);
    });
  } catch {
    return [];
  }
}

/**
 * Calculate total size of the offline bucket in bytes.
 */
export async function getOfflineStorageSize(): Promise<number> {
  const tracks = await getAllOfflineTracks();
  return tracks.reduce((acc, curr) => acc + (curr.size || 0), 0);
}

/**
 * Clear all tracks from the offline bucket.
 */
export async function clearAllOffline(): Promise<void> {
  try {
    const db = await getDB();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    store.clear();

    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => {
        offlineTrackIds.clear();
        memoryUrlCache.forEach((url) => URL.revokeObjectURL(url));
        memoryUrlCache.clear();
        notifyStorageUpdated();
        resolve();
      };
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (err) {
    console.error("[OfflineStorage] Clear failed:", err);
  }
}

/**
 * Format bytes to human readable format (e.g. "42.5 MB").
 */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    const kb = bytes / 1024;
    return `${kb.toFixed(1)} KB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export const OFFLINE_STORAGE_EVENT = "cloudbeats:offline-storage-updated";

function notifyStorageUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_STORAGE_EVENT));
  }
}
