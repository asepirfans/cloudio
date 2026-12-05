import type { Track } from "@/types/music";
import { isTrackOffline } from "@/services/offline-storage";
import { audioLogger } from "./logger";
import { unmaskStreamUrl } from "./vault";

const resolvedDurations = new Map<string, { duration: number; at: number }>();

const DURATION_TTL_MS = 30 * 60 * 1000;
const DEFAULT_URL_TTL_MS = 15 * 60 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;
const FAILURE_COOLDOWN_MS = 15000;
const CHUNK_BYTES = 1024 * 1024; // 1MB chunks bypass YouTube single-stream pacing
const MAX_BLOB_BYTES = 25 * 1024 * 1024; // Cap per-track RAM usage (skip blob for long mixes)
const MAX_CHUNKS = 64;
const RESOLVE_AND_DOWNLOAD_TIMEOUT_MS = 60000;

export function rememberResolvedDuration(id: string, duration: unknown) {
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) return;
  resolvedDurations.delete(id);
  resolvedDurations.set(id, { duration, at: Date.now() });
  if (resolvedDurations.size > 32) resolvedDurations.delete(resolvedDurations.keys().next().value!);
}

export function getResolvedDuration(id: string): number | null {
  const cached = resolvedDurations.get(id);
  return cached && Date.now() - cached.at < DURATION_TTL_MS ? cached.duration : null;
}

const retainedIds = new Set<string>();
const retainedBlobIds = new Set<string>();
const preparedUrls = new Map<string, { url: string; at: number; expiresAt: number }>();
const preparedBlobs = new Map<string, { blobUrl: string; size: number; at: number }>();
const blobSkipped = new Set<string>();
const failed = new Map<string, number>();

type PendingPreparation = {
  controller: AbortController;
  promise: Promise<boolean>;
  wantBlob: boolean;
};
const pending = new Map<string, PendingPreparation>();

function revokeBlob(id: string) {
  const entry = preparedBlobs.get(id);
  if (!entry) return;
  preparedBlobs.delete(id);
  try {
    URL.revokeObjectURL(entry.blobUrl);
  } catch {
    // Ignore revocation errors in non-browser environments
  }
}

export function retainPreparedTracks(ids: string[], blobIds: string[] = ids) {
  retainedIds.clear();
  for (const id of ids) if (id) retainedIds.add(id);

  retainedBlobIds.clear();
  for (const id of blobIds) if (id) retainedBlobIds.add(id);

  for (const [id, preparation] of pending) {
    if (!retainedIds.has(id)) {
      preparation.controller.abort();
    } else if (preparation.wantBlob && !retainedBlobIds.has(id)) {
      preparation.wantBlob = false;
      if (getPreparedRemoteUrl(id)) {
        preparation.controller.abort();
      }
    }
  }

  for (const id of Array.from(preparedBlobs.keys())) {
    if (!retainedBlobIds.has(id)) {
      revokeBlob(id);
    }
  }
  for (const id of Array.from(blobSkipped)) {
    if (!retainedBlobIds.has(id)) {
      blobSkipped.delete(id);
    }
  }

  const now = Date.now();
  for (const [id, prepared] of preparedUrls) {
    if (!retainedIds.has(id) || now >= prepared.expiresAt) {
      preparedUrls.delete(id);
    }
  }

  prune(failed, FAILURE_COOLDOWN_MS);
}

export function hasPreparedBlob(id: string): boolean {
  return preparedBlobs.has(id);
}

export function getPreparedRemoteUrl(id: string): string | null {
  const prepared = preparedUrls.get(id);
  if (!prepared || Date.now() >= prepared.expiresAt) {
    preparedUrls.delete(id);
    return null;
  }
  return prepared.url;
}

export function getPreparedTrackUrl(id: string): string | null {
  const blob = preparedBlobs.get(id);
  if (blob) return blob.blobUrl;
  return getPreparedRemoteUrl(id);
}

export function prewarmNextTrack(track: Track): Promise<boolean> {
  return startPreparation(track, true);
}

export function prewarmTrackMetadata(track: Track): Promise<boolean> {
  return startPreparation(track, false);
}

function startPreparation(track: Track, wantBlob: boolean): Promise<boolean> {
  if (!track?.id || !retainedIds.has(track.id)) return Promise.resolve(false);
  if (wantBlob && !retainedBlobIds.has(track.id)) return Promise.resolve(false);
  if (isTrackOffline(track.id)) return Promise.resolve(true);
  if (wantBlob && (preparedBlobs.has(track.id) || (blobSkipped.has(track.id) && getPreparedRemoteUrl(track.id)))) {
    return Promise.resolve(true);
  }
  if (!wantBlob && getPreparedRemoteUrl(track.id)) return Promise.resolve(true);

  const existing = pending.get(track.id);
  if (existing && !existing.controller.signal.aborted) {
    if (wantBlob) existing.wantBlob = true;
    return existing.promise;
  }

  const failedAt = failed.get(track.id);
  if (failedAt && Date.now() - failedAt < FAILURE_COOLDOWN_MS) return Promise.resolve(false);

  const controller = new AbortController();
  const preparation: PendingPreparation = { controller, promise: Promise.resolve(false), wantBlob };
  const promise = prepare(track, preparation);
  preparation.promise = promise;
  pending.set(track.id, preparation);
  return promise;
}

function isValidAudioContentType(type: string): boolean {
  return /^(audio\/|video\/mp4|application\/octet-stream)/.test(type);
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

async function resolveTrackUrl(track: Track, controller: AbortController): Promise<string | null> {
  const cached = getPreparedRemoteUrl(track.id);
  if (cached) return cached;

  const resolved = await fetch(`/api/resolve/${encodeURIComponent(track.id)}`, {
    method: "POST",
    signal: controller.signal,
    cache: "no-store",
  });
  if (!resolved.ok) throw new Error(`Resolve HTTP ${resolved.status}`);
  const data = await resolved.json();
  if (data.status !== "warmed") {
    throw new Error("Resolver did not confirm warm state");
  }
  const resolvedUrl = data.ticket ? unmaskStreamUrl(data.ticket) : data.url;
  if (typeof resolvedUrl !== "string" || !resolvedUrl) {
    throw new Error("Resolver did not confirm warm state");
  }
  const expiresAt =
    typeof data.expiresAt === "number"
      ? data.expiresAt * 1000 - EXPIRY_MARGIN_MS
      : Date.now() + DEFAULT_URL_TTL_MS;
  rememberResolvedDuration(track.id, data.duration);
  if (controller.signal.aborted || !retainedIds.has(track.id)) return null;

  preparedUrls.set(track.id, { url: resolvedUrl, at: Date.now(), expiresAt });
  return resolvedUrl;
}

async function readStreamedBlob(
  response: Response,
  contentType: string,
  trackId: string,
  controller: AbortController
): Promise<Blob | null> {
  const expectedSize = Number(response.headers.get("content-length")) || 0;
  if (expectedSize > MAX_BLOB_BYTES) {
    await response.body?.cancel();
    audioLogger.log("prewarm.blob-skipped-size", { trackId, bytes: expectedSize });
    return null;
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0 || (expectedSize > 0 && buffer.byteLength !== expectedSize)) {
      throw new Error("Truncated audio download");
    }
    if (buffer.byteLength > MAX_BLOB_BYTES) {
      audioLogger.log("prewarm.blob-skipped-size", { trackId, bytes: buffer.byteLength });
      return null;
    }
    return new Blob([buffer], { type: contentType || "audio/mp4" });
  }

  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let totalSize = 0;

  try {
    while (true) {
      if (controller.signal.aborted || !retainedBlobIds.has(trackId)) {
        await reader.cancel();
        return null;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalSize += value.byteLength;
      if (totalSize > MAX_BLOB_BYTES) {
        await reader.cancel();
        audioLogger.log("prewarm.blob-skipped-size", { trackId, bytes: totalSize });
        return null;
      }
      chunks.push(value.slice().buffer);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalSize === 0 || (expectedSize > 0 && totalSize !== expectedSize)) {
    throw new Error("Truncated audio download");
  }

  return new Blob(chunks, { type: contentType || "audio/mp4" });
}

async function downloadAudioBlob(
  resolvedUrl: string,
  track: Track,
  controller: AbortController
): Promise<Blob | null> {
  const isYtm = track.provider === "ytm" || resolvedUrl.includes("/stream");

  if (!isYtm) {
    try {
      const response = await fetch(resolvedUrl, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!isValidAudioContentType(contentType)) {
        await response.body?.cancel();
        return null;
      }
      return await readStreamedBlob(response, contentType, track.id, controller);
    } catch {
      // Non-fatal for third-party providers with strict CORS policies; direct URL remains usable
      return null;
    }
  }

  // Direct cross-origin chunked Range download from resolver (0 bytes through Vercel).
  // 1MB Range chunks bypass YouTube single-stream throttling.
  const firstRes = await fetch(resolvedUrl, {
    headers: { Range: `bytes=0-${CHUNK_BYTES - 1}` },
    signal: controller.signal,
    cache: "no-store",
  });

  if (!firstRes.ok && firstRes.status !== 206) {
    await firstRes.body?.cancel();
    if ([401, 403, 404, 410].includes(firstRes.status)) {
      preparedUrls.delete(track.id);
    }
    throw new Error(`Audio blob HTTP ${firstRes.status}`);
  }

  const contentType = (firstRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!isValidAudioContentType(contentType)) {
    await firstRes.body?.cancel();
    preparedUrls.delete(track.id);
    throw new Error("Invalid audio blob content-type");
  }

  if (firstRes.status === 200) {
    return await readStreamedBlob(firstRes, contentType, track.id, controller);
  }

  const firstRange = parseContentRange(firstRes.headers.get("content-range"));
  if (!firstRange || firstRange.start !== 0) {
    await firstRes.body?.cancel();
    throw new Error("Invalid Content-Range header on partial response");
  }

  if (firstRange.total > MAX_BLOB_BYTES) {
    await firstRes.body?.cancel();
    audioLogger.log("prewarm.blob-skipped-size", { trackId: track.id, bytes: firstRange.total });
    return null;
  }

  const firstChunk = await firstRes.arrayBuffer();
  const expectedFirst = firstRange.end - firstRange.start + 1;
  if (firstChunk.byteLength !== expectedFirst) {
    throw new Error("Truncated initial audio chunk");
  }

  const chunks: ArrayBuffer[] = [firstChunk];
  let downloaded = firstChunk.byteLength;
  let chunkCount = 1;

  while (downloaded < firstRange.total) {
    if (controller.signal.aborted || !retainedBlobIds.has(track.id)) {
      return null;
    }
    if (++chunkCount > MAX_CHUNKS) {
      audioLogger.log("prewarm.blob-skipped-chunks", { trackId: track.id });
      return null;
    }

    const end = Math.min(downloaded + CHUNK_BYTES - 1, firstRange.total - 1);
    const chunkRes = await fetch(resolvedUrl, {
      headers: { Range: `bytes=${downloaded}-${end}` },
      signal: controller.signal,
      cache: "no-store",
    });

    if (chunkRes.status !== 206) {
      await chunkRes.body?.cancel();
      if ([401, 403, 404, 410].includes(chunkRes.status)) {
        preparedUrls.delete(track.id);
      }
      throw new Error(`Audio chunk HTTP ${chunkRes.status}`);
    }

    const chunkBuf = await chunkRes.arrayBuffer();
    const expectedLen = end - downloaded + 1;
    if (chunkBuf.byteLength !== expectedLen) {
      throw new Error("Truncated audio chunk");
    }

    chunks.push(chunkBuf);
    downloaded += chunkBuf.byteLength;
  }

  return new Blob(chunks, { type: contentType || "audio/mp4" });
}

async function prepare(track: Track, preparation: PendingPreparation): Promise<boolean> {
  const { controller } = preparation;
  const timeout = setTimeout(() => controller.abort(), RESOLVE_AND_DOWNLOAD_TIMEOUT_MS);
  try {
    audioLogger.log("prewarm.start", { trackId: track.id, wantBlob: preparation.wantBlob });
    const resolvedUrl = await resolveTrackUrl(track, controller);
    if (!resolvedUrl || controller.signal.aborted || !retainedIds.has(track.id)) return false;

    if (!preparation.wantBlob || !retainedBlobIds.has(track.id)) {
      failed.delete(track.id);
      audioLogger.log("prewarm.resolved", { trackId: track.id });
      return true;
    }

    const blob = await downloadAudioBlob(resolvedUrl, track, controller);
    if (controller.signal.aborted || !retainedIds.has(track.id)) return false;

    if (blob && retainedBlobIds.has(track.id)) {
      revokeBlob(track.id);
      const blobUrl = URL.createObjectURL(blob);
      preparedBlobs.set(track.id, { blobUrl, size: blob.size, at: Date.now() });
      failed.delete(track.id);
      audioLogger.log("prewarm.blob-ready", { trackId: track.id, bytes: blob.size });
      return true;
    }

    // Skipped blob (e.g. > 25MB or third-party CORS); resolved URL is still warm
    if (retainedBlobIds.has(track.id)) {
      blobSkipped.add(track.id);
    }
    failed.delete(track.id);
    audioLogger.log("prewarm.ready", { trackId: track.id });
    return true;
  } catch (error) {
    if (!controller.signal.aborted && retainedIds.has(track.id)) {
      failed.set(track.id, Date.now());
      audioLogger.warn("prewarm.failed", { trackId: track.id }, error);
    }
    return false;
  } finally {
    clearTimeout(timeout);
    controller.abort();
    if (pending.get(track.id)?.controller === controller) pending.delete(track.id);
  }
}

function prune(entries: Map<string, number>, ttl: number) {
  const now = Date.now();
  for (const [id, at] of entries) if (now - at >= ttl) entries.delete(id);
  while (entries.size > 32) entries.delete(entries.keys().next().value!);
}

export async function getDirectStreamUrl(
  track: Pick<Track, "id"> & Partial<Pick<Track, "provider" | "providerTrackId">> | string,
  forceRefresh = false
): Promise<string> {
  const trackId = typeof track === "string" ? track : track.id;
  const parts = trackId.split(":");
  const providerTrackId =
    parts.length > 1
      ? parts.slice(1).join(":")
      : typeof track === "object" && track.providerTrackId
        ? track.providerTrackId
        : trackId;

  if (!forceRefresh) {
    const preparedUrl = getPreparedRemoteUrl(trackId);
    if (preparedUrl) return preparedUrl;
  }

  try {
    const res = await fetch(`/api/resolve/${encodeURIComponent(trackId)}${forceRefresh ? "?refresh=1" : ""}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      const resolvedUrl = data?.ticket ? unmaskStreamUrl(data.ticket) : data?.url;
      if (resolvedUrl) {
        const expiresAt =
          typeof data.expiresAt === "number"
            ? data.expiresAt * 1000 - EXPIRY_MARGIN_MS
            : Date.now() + DEFAULT_URL_TTL_MS;
        preparedUrls.set(trackId, { url: resolvedUrl, at: Date.now(), expiresAt });
        return resolvedUrl;
      }
    }
  } catch {}

  return `/stream-vault/stream?id=${encodeURIComponent(providerTrackId)}${forceRefresh ? "&refresh=1" : ""}`;
}
