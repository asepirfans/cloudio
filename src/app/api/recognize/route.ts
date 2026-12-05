import { NextRequest, NextResponse } from "next/server";
import { getYtClient } from "@/music/ytm/client";
import { normalizeYouTubeMusicTrack } from "@/music/normalize";
import {
  getResolverBaseUrl,
  getResolverAuthHeaders,
  isCrossSiteMediaRequest,
} from "@/audio/resolver-auth";
import type { Track } from "@/types/music";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 1_048_576;
const MIN_AUDIO_BYTES = 8_000;
const RECOGNIZE_TIMEOUT_MS = 20_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 12;
const MAX_RATE_KEYS = 500;

const rateBuckets = new Map<string, number[]>();

const UNWANTED_VARIANT_WORDS = [
  "karaoke",
  "instrumental",
  "8d audio",
  "slowed",
  "sped up",
  "nightcore",
  "pitched",
  "remix",
  "cover",
  "tribute",
];

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("cf-connecting-ip")?.trim() ||
    "local"
  );
}

function checkRateLimit(clientKey: string, now = Date.now()): boolean {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const existing = (rateBuckets.get(clientKey) || []).filter((ts) => ts > cutoff);
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateBuckets.set(clientKey, existing);
    return false;
  }
  existing.push(now);
  rateBuckets.set(clientKey, existing);

  if (rateBuckets.size > MAX_RATE_KEYS) {
    for (const [key, stamps] of rateBuckets.entries()) {
      const fresh = stamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) rateBuckets.delete(key);
      if (rateBuckets.size <= MAX_RATE_KEYS) break;
    }
  }
  return true;
}

function isValidWavHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  );
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\((?:feat\.?|ft\.?|official|video|audio|lyric)[^)]*\)/gi, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreCatalogCandidate(
  track: Track,
  recognizedTitle: string,
  recognizedArtist: string
): number {
  const recTitleNorm = normalizeText(recognizedTitle);
  const recArtistNorm = normalizeText(recognizedArtist);
  const candTitleNorm = normalizeText(track.title || "");
  const candArtistNorm = normalizeText(track.artist || "");

  let score = 0;

  if (candTitleNorm === recTitleNorm) score += 10;
  else if (recTitleNorm && candTitleNorm.includes(recTitleNorm)) score += 6;
  else if (candTitleNorm && recTitleNorm.includes(candTitleNorm)) score += 4;

  const primaryRecArtist = recArtistNorm.split(/\s*(?:and|&|,|feat|ft)\s*/)[0]?.trim() || recArtistNorm;
  if (candArtistNorm === recArtistNorm || (primaryRecArtist && candArtistNorm === primaryRecArtist)) {
    score += 8;
  } else if (primaryRecArtist && candArtistNorm.includes(primaryRecArtist)) {
    score += 5;
  }

  const rawCandTitle = (track.title || "").toLowerCase();
  const rawRecTitle = recognizedTitle.toLowerCase();
  for (const variant of UNWANTED_VARIANT_WORDS) {
    if (rawCandTitle.includes(variant) && !rawRecTitle.includes(variant)) {
      score -= 5;
    }
  }

  if (track.duration && track.duration > 600) {
    score -= 6;
  }

  return score;
}

export async function POST(req: NextRequest) {
  if (isCrossSiteMediaRequest(req)) {
    return NextResponse.json(
      { error: "Cross-site requests are not allowed", matched: false },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (
    contentType !== "audio/wav" &&
    contentType !== "audio/x-wav" &&
    contentType !== "audio/wave" &&
    contentType !== "application/octet-stream"
  ) {
    return NextResponse.json(
      { error: "Unsupported Content-Type; expected audio/wav", matched: false },
      { status: 415, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientKey = getClientKey(req);
  if (!checkRateLimit(clientKey)) {
    return NextResponse.json(
      { error: "Terlalu banyak permintaan deteksi. Coba lagi sebentar ya.", matched: false },
      {
        status: 429,
        headers: { "Cache-Control": "no-store", "Retry-After": "60" },
      }
    );
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio terlalu besar (maksimal 1 MB)", matched: false },
      { status: 413, headers: { "Cache-Control": "no-store" } }
    );
  }

  const resolverBase = getResolverBaseUrl();
  if (!resolverBase) {
    return NextResponse.json(
      { error: "Layanan deteksi audio belum dikonfigurasi", matched: false },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  let audioBuffer: ArrayBuffer;
  try {
    audioBuffer = await req.arrayBuffer();
  } catch {
    return NextResponse.json(
      { error: "Gagal membaca data audio", matched: false },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (audioBuffer.byteLength > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio terlalu besar (maksimal 1 MB)", matched: false },
      { status: 413, headers: { "Cache-Control": "no-store" } }
    );
  }

  const audioBytes = new Uint8Array(audioBuffer);
  if (audioBytes.byteLength < MIN_AUDIO_BYTES || !isValidWavHeader(audioBytes)) {
    return NextResponse.json(
      { error: "Format audio tidak valid atau terlalu pendek", matched: false },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const upstreamRes = await fetch(`${resolverBase}/recognize`, {
      method: "POST",
      headers: getResolverAuthHeaders({
        "Content-Type": "audio/wav",
      }),
      body: audioBytes,
      cache: "no-store",
      signal: AbortSignal.timeout(RECOGNIZE_TIMEOUT_MS),
    });

    if (upstreamRes.status === 429) {
      return NextResponse.json(
        { error: "Mesin deteksi sedang sibuk, coba beberapa detik lagi.", matched: false },
        { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": "3" } }
      );
    }

    if (!upstreamRes.ok) {
      return NextResponse.json(
        { error: "Gagal menghubungi mesin deteksi lagu", matched: false },
        { status: 502, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const recognition = await upstreamRes.json();
    const match = recognition?.match;

    if (!recognition?.matched || !match?.title || !match?.artist) {
      return NextResponse.json(
        {
          matched: false,
          recognized: null,
          track: null,
          alternatives: [],
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const recognized = {
      title: String(match.title).trim(),
      artist: String(match.artist).trim(),
      album: typeof match.album === "string" ? match.album.trim() : undefined,
      artworkUrl:
        typeof match.artworkUrl === "string" && match.artworkUrl.startsWith("https://")
          ? match.artworkUrl
          : undefined,
    };

    let bestTrack: Track | null = null;
    let alternatives: Track[] = [];

    try {
      const yt = await getYtClient();
      const query = `${recognized.title} ${recognized.artist}`;
      const searchRes = await yt.music.search(query, { type: "song" });
      const rawSongs = (searchRes?.songs?.contents || []) as any[];

      const seenIds = new Set<string>();
      const scored: { track: Track; score: number }[] = [];

      for (const raw of rawSongs.slice(0, 12)) {
        const candidate = normalizeYouTubeMusicTrack(raw);
        if (!candidate.id || !candidate.title || !candidate.artist) continue;
        if (seenIds.has(candidate.id)) continue;
        seenIds.add(candidate.id);

        scored.push({
          track: candidate,
          score: scoreCatalogCandidate(candidate, recognized.title, recognized.artist),
        });
      }

      scored.sort((a, b) => b.score - a.score);
      if (scored.length > 0) {
        bestTrack = scored[0].track;
        alternatives = scored.slice(1, 4).map((entry) => entry.track);
      }
    } catch (catalogErr) {
      console.warn("[API /api/recognize] catalog lookup failed:", catalogErr);
    }

    return NextResponse.json(
      {
        matched: true,
        recognized,
        track: bestTrack,
        alternatives,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[API /api/recognize] error:", err);
    return NextResponse.json(
      { error: "Deteksi lagu terputus atau melewati batas waktu", matched: false },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
