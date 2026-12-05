import { NextRequest, NextResponse } from "next/server";
import type { LyricLine, Lyrics } from "@/types/music";
import { getYtClient } from "@/music/ytm/client";

const LRCLIB_BASE = "https://lrclib.net/api";
const MAX_TITLE_CHARS = 250;
const MAX_ARTIST_CHARS = 200;
const MAX_TRACK_ID_CHARS = 128;
const MAX_LRC_CHARS = 100_000;
const MAX_LRC_LINES = 1000;
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const METADATA_TAG_PATTERNS: RegExp[] = [
  /^(?:official )?(?:music )?video$/i,
  /^(?:official )?audio$/i,
  /^(?:official )?lyrics?(?: video)?$/i,
  /^visualizer$/i,
  /^live(?: at .+)?$/i,
  /^remaster(?:ed)?(?: \d+)?$/i,
  /^(?:hd|4k|1080p)$/i,
  /^feat\.? .+$/i,
  /^ft\.? .+$/i,
];

function getSignalWithTimeout(reqSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return reqSignal ? AbortSignal.any([reqSignal, timeoutSignal]) : timeoutSignal;
}

function parseLRC(lrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const bounded = lrcText.length > MAX_LRC_CHARS ? lrcText.slice(0, MAX_LRC_CHARS) : lrcText;
  const lineRegex = /^\[(\d{2,3}):(\d{2})\.(\d{2,3})\](.*)$/;

  for (const raw of bounded.split("\n")) {
    if (lines.length >= MAX_LRC_LINES) break;
    const trimmed = raw.trimStart();
    const match = lineRegex.exec(trimmed);
    if (!match) continue;
    const minutes = parseInt(match[1], 10);
    const seconds = parseInt(match[2], 10);
    const ms = parseInt(match[3].padEnd(3, "0"), 10);
    const time = minutes * 60 + seconds + ms / 1000;
    const text = match[4].trim();
    lines.push({ time, text });
  }

  return lines.sort((a, b) => a.time - b.time);
}

function isMetadataTag(inner: string): boolean {
  const normalized = inner.trim();
  if (!normalized) return false;
  return METADATA_TAG_PATTERNS.some((pattern) => pattern.test(normalized));
}

function cleanTrackTitle(raw: string): string {
  if (!raw) return "";
  // Collapse whitespace first so all subsequent checks operate in linear O(n) time
  const collapsed = raw.slice(0, MAX_TITLE_CHARS).replace(/\s+/g, " ").trim();
  const withoutTags = collapsed.replace(/\[([^[\]]*)\]|\(([^()]*)\)/g, (full, sq, paren) => {
    const inner = typeof sq === "string" ? sq : paren;
    return isMetadataTag(inner) ? " " : full;
  });

  return withoutTags
    .replace(/\b(?:feat|ft)\.? [^()[\]]+/gi, " ")
    .replace(/ - (?:official )?video\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanArtistName(raw: string): string {
  if (!raw) return "";
  let s = raw.slice(0, MAX_ARTIST_CHARS).replace(/\s+/g, " ").trim();
  s = s.replace(/(?: - Topic| VEVO)$/i, "").trim();

  const cutIdx = s.search(/,|&|\b(?:feat|ft)\.?(?: |$)/i);
  if (cutIdx !== -1) {
    s = s.slice(0, cutIdx);
  }
  return s.trim();
}

export async function GET(req: NextRequest) {
  const rawArtist = req.nextUrl.searchParams.get("artist") ?? "";
  const rawTitle = req.nextUrl.searchParams.get("title") ?? "";
  const durationParam = req.nextUrl.searchParams.get("duration");
  const rawTrackId = req.nextUrl.searchParams.get("trackId") ?? "";
  const rawVideoId = req.nextUrl.searchParams.get("videoId") ?? "";

  if (
    rawArtist.length > MAX_ARTIST_CHARS ||
    rawTitle.length > MAX_TITLE_CHARS ||
    rawTrackId.length > MAX_TRACK_ID_CHARS ||
    rawVideoId.length > 64
  ) {
    return NextResponse.json({ error: "Query parameters exceed maximum length" }, { status: 400 });
  }

  const artist = rawArtist;
  const title = rawTitle;
  const trackId = rawTrackId;

  if (!artist.trim() && !title.trim()) {
    return NextResponse.json({ lyrics: null });
  }

  // Extract and validate YouTube videoId (11-char URL-safe base64)
  let candidateVideoId = rawVideoId.trim();
  if (!candidateVideoId && trackId) {
    if (trackId.startsWith("ytm:")) {
      candidateVideoId = trackId.slice(4);
    } else if (!trackId.includes(":")) {
      candidateVideoId = trackId;
    }
  }
  const videoId = VIDEO_ID_REGEX.test(candidateVideoId) ? candidateVideoId : "";

  const cleanTitle = cleanTrackTitle(title) || title.trim();
  const cleanArtist = cleanArtistName(artist) || artist.trim();
  const parsedDuration = durationParam ? Number(durationParam) : NaN;
  const durationNum =
    Number.isFinite(parsedDuration) && parsedDuration > 0 && parsedDuration <= 86400
      ? Math.round(parsedDuration)
      : undefined;

  const cacheHeaders = {
    "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
  };
  const missHeaders = {
    "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
  };

  // 1. Tier 1: LRCLIB exact get (provides synced lyrics)
  if (!req.signal?.aborted && cleanTitle) {
    try {
      const params = new URLSearchParams({ artist_name: cleanArtist, track_name: cleanTitle });
      if (durationNum) {
        params.set("duration", String(durationNum));
      }

      const res = await fetch(`${LRCLIB_BASE}/get?${params}`, {
        headers: { "Lrclib-Client": "Cloudio/1.0 (https://github.com)" },
        cache: "no-store",
        signal: getSignalWithTimeout(req.signal, 6000),
      });

      if (res.ok) {
        const data = await res.json();
        const syncedStr = typeof data?.syncedLyrics === "string" && data.syncedLyrics.trim() ? data.syncedLyrics : undefined;
        const plainStr = typeof data?.plainLyrics === "string" && data.plainLyrics.trim() ? data.plainLyrics : undefined;
        if (syncedStr || plainStr) {
          const lyrics: Lyrics = {
            trackId: trackId || `${cleanArtist}:${cleanTitle}`,
            plain: plainStr,
            synced: syncedStr ? parseLRC(syncedStr) : undefined,
            source: syncedStr ? "LRCLIB (Sinkron)" : "LRCLIB",
          };
          return NextResponse.json({ lyrics }, { headers: cacheHeaders });
        }
      }
    } catch (err) {
      console.warn("[API /lyrics] LRCLIB get error:", err);
    }
  }

  // 2. Tier 2: LRCLIB search fallback (fuzzy search for synced lyrics)
  if (!req.signal?.aborted) {
    try {
      const searchQueries = Array.from(
        new Set([`${cleanTitle} ${cleanArtist}`.trim(), cleanTitle.trim()].filter(Boolean))
      );

      for (const query of searchQueries) {
        if (req.signal?.aborted) break;

        const res = await fetch(`${LRCLIB_BASE}/search?q=${encodeURIComponent(query)}`, {
          headers: { "Lrclib-Client": "Cloudio/1.0 (https://github.com)" },
          cache: "no-store",
          signal: getSignalWithTimeout(req.signal, 6000),
        });

        if (res.ok) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const list: any[] = await res.json();
          if (Array.isArray(list) && list.length > 0) {
            // Prioritize result with synced lyrics and close duration if possible
            const best =
              list.find((item) => {
                if (typeof item?.syncedLyrics !== "string" || !item.syncedLyrics.trim()) return false;
                if (durationNum && typeof item.duration === "number") {
                  return Math.abs(item.duration - durationNum) <= 12;
                }
                return true;
              }) ||
              list.find((item) => typeof item?.syncedLyrics === "string" && item.syncedLyrics.trim()) ||
              list[0];

            const syncedStr = typeof best?.syncedLyrics === "string" && best.syncedLyrics.trim() ? best.syncedLyrics : undefined;
            const plainStr = typeof best?.plainLyrics === "string" && best.plainLyrics.trim() ? best.plainLyrics : undefined;

            if (syncedStr || plainStr) {
              const lyrics: Lyrics = {
                trackId: trackId || `${cleanArtist}:${cleanTitle}`,
                plain: plainStr,
                synced: syncedStr ? parseLRC(syncedStr) : undefined,
                source: syncedStr ? "LRCLIB (Sinkron)" : "LRCLIB",
              };
              return NextResponse.json({ lyrics }, { headers: cacheHeaders });
            }
          }
        }
      }
    } catch (err) {
      console.warn("[API /lyrics] LRCLIB search error:", err);
    }
  }

  // 3. Tier 3: YouTube Music Native Lyrics (Musixmatch / Official)
  if (videoId && !req.signal?.aborted) {
    try {
      const yt = await getYtClient();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const yLyrics: any = await yt.music.getLyrics(videoId).catch(() => null);
      if (yLyrics) {
        const plainText = yLyrics.description?.toString();
        const footerText = yLyrics.footer?.toString() || "YouTube Music";
        if (plainText && plainText.trim().length > 0) {
          const lyrics: Lyrics = {
            trackId: trackId || videoId,
            plain: plainText.trim(),
            source: footerText,
          };
          return NextResponse.json({ lyrics }, { headers: cacheHeaders });
        }
      }
    } catch (err) {
      console.warn("[API /lyrics] YTM lyrics fetch error:", err);
    }
  }

  // 4. Tier 4: Search YouTube Music for track if videoId was missing
  if (!videoId && !req.signal?.aborted && (cleanTitle || cleanArtist)) {
    try {
      const yt = await getYtClient();
      const searchRes = await yt.music.search(`${cleanTitle} ${cleanArtist}`.trim(), { type: "song" });
      const foundSong = searchRes.songs?.contents?.[0];
      if (foundSong?.id && !req.signal?.aborted) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const yLyrics: any = await yt.music.getLyrics(foundSong.id).catch(() => null);
        if (yLyrics) {
          const plainText = yLyrics.description?.toString();
          const footerText = yLyrics.footer?.toString() || "YouTube Music";
          if (plainText && plainText.trim().length > 0) {
            const lyrics: Lyrics = {
              trackId: trackId || foundSong.id,
              plain: plainText.trim(),
              source: footerText,
            };
            return NextResponse.json({ lyrics }, { headers: cacheHeaders });
          }
        }
      }
    } catch (err) {
      console.warn("[API /lyrics] YTM search lyrics fallback error:", err);
    }
  }

  // No lyrics found on any tier
  return NextResponse.json({ lyrics: null }, { headers: missHeaders });
}
