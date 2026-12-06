import { NextRequest, NextResponse } from "next/server";
import { getYtClient } from "@/music/ytm/client";
import { normalizeYouTubeMusicTrack } from "@/music/normalize";
import {
  getResolverBaseUrl,
  getResolverAuthHeaders,
  isCrossSiteMediaRequest,
} from "@/audio/resolver-auth";
import { maskStreamUrl } from "@/audio/vault";
import { extractRecognizableSocialUrl } from "@/services/social-url";
import type { Track } from "@/types/music";

export const runtime = "nodejs";

const RECOGNIZE_URL_TIMEOUT_MS = 38_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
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

  const primaryRecArtist =
    recArtistNorm.split(/\s*(?:and|&|,|feat|ft)\s*/)[0]?.trim() || recArtistNorm;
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

function buildPlayableSocialTrack(rawSound: unknown, platform: string): Track | null {
  if (!rawSound || typeof rawSound !== "object") return null;
  const s = rawSound as Record<string, unknown>;
  const streamUrl = typeof s.streamUrl === "string" ? s.streamUrl.trim() : "";
  if (!streamUrl) return null;

  const ticket = maskStreamUrl(streamUrl);
  if (!ticket) return null;

  const id = typeof s.id === "string" && s.id.trim() ? s.id.trim() : `social:${platform}:${Date.now()}`;
  const title = typeof s.title === "string" && s.title.trim() ? s.title.trim() : "Sound Media";
  const artist = typeof s.artist === "string" && s.artist.trim() ? s.artist.trim() : "Creator";
  const artworkUrl =
    typeof s.artworkUrl === "string" && s.artworkUrl.startsWith("https://")
      ? s.artworkUrl
      : undefined;
  const duration =
    typeof s.duration === "number" && Number.isFinite(s.duration) && s.duration > 0
      ? Math.round(s.duration)
      : undefined;

  return {
    id,
    title,
    artist,
    artworkUrl,
    duration,
    provider: "local",
    providerTrackId: id,
    stream: {
      type: "direct",
      url: `/stream-vault/stream?vault=${ticket}`,
    },
  };
}

export async function POST(req: NextRequest) {
  if (isCrossSiteMediaRequest(req)) {
    return NextResponse.json(
      { error: "Cross-site requests are not allowed", matched: false },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return NextResponse.json(
      { error: "Unsupported Content-Type; expected application/json", matched: false },
      { status: 415, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientKey = getClientKey(req);
  if (!checkRateLimit(clientKey)) {
    return NextResponse.json(
      { error: "Terlalu banyak permintaan deteksi link. Coba sebentar lagi ya.", matched: false },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid", matched: false },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rawInput = typeof record.url === "string" ? record.url : "";
  const mode: "sound" | "shazam" = record.mode === "shazam" ? "shazam" : "sound";

  const extracted = extractRecognizableSocialUrl(rawInput);
  if (!extracted) {
    return NextResponse.json(
      {
        error: "Link belum didukung. Tempel link TikTok, Instagram Reels, atau YouTube/Shorts.",
        matched: false,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const resolverBase = getResolverBaseUrl();
  if (!resolverBase) {
    return NextResponse.json(
      { error: "Layanan deteksi link belum dikonfigurasi", matched: false },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const upstreamRes = await fetch(`${resolverBase}/recognize-url`, {
      method: "POST",
      headers: getResolverAuthHeaders({
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({ url: extracted.url, mode }),
      cache: "no-store",
      signal: AbortSignal.timeout(RECOGNIZE_URL_TIMEOUT_MS),
    });

    if (upstreamRes.status === 429) {
      return NextResponse.json(
        { error: "Mesin deteksi sedang sibuk, coba beberapa detik lagi.", matched: false },
        { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": "3" } }
      );
    }

    if (upstreamRes.status === 404) {
      return NextResponse.json(
        {
          error: "Gagal mengambil audio dari link tersebut. Pastikan videonya publik (tidak di-private).",
          matched: false,
          platform: extracted.platform,
        },
        { status: 404, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (!upstreamRes.ok) {
      return NextResponse.json(
        { error: "Gagal memproses link tersebut", matched: false },
        { status: 502, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const recognition = await upstreamRes.json();
    const match = recognition?.match;
    const platform = String(recognition?.platform || extracted.platform);
    const source = recognition?.source || null;
    const mediaMeta = recognition?.mediaMeta || null;
    const isGenericTitle = Boolean(recognition?.isGenericTitle);
    const soundTrack = buildPlayableSocialTrack(recognition?.soundTrack, platform);

    const recognized =
      match && typeof match.title === "string" && match.title.trim()
        ? {
            title: String(match.title).trim(),
            artist: String(match.artist || "").trim(),
            album: typeof match.album === "string" ? match.album.trim() : undefined,
            artworkUrl:
              typeof match.artworkUrl === "string" && match.artworkUrl.startsWith("https://")
                ? match.artworkUrl
                : undefined,
          }
        : null;

    let bestTrack: Track | null = null;
    let alternatives: Track[] = [];

    const shouldLookupCatalog =
      Boolean(recognized?.title) && (mode === "shazam" || !isGenericTitle);

    if (shouldLookupCatalog && recognized) {
      try {
        const yt = await getYtClient();
        const query = recognized.artist
          ? `${recognized.title} ${recognized.artist}`
          : recognized.title;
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
        console.warn("[API /api/recognize-url] catalog lookup failed:", catalogErr);
      }
    }

    const matched = mode === "sound"
      ? Boolean(soundTrack || recognized)
      : Boolean(recognition?.matched && recognized);

    return NextResponse.json(
      {
        matched,
        mode,
        source,
        platform,
        isGenericTitle,
        soundTrack,
        recognized,
        mediaMeta,
        track: bestTrack,
        alternatives,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[API /api/recognize-url] error:", err);
    return NextResponse.json(
      { error: "Deteksi link terputus atau melewati batas waktu", matched: false },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
