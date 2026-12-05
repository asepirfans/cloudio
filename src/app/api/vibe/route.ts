import { NextRequest, NextResponse } from "next/server";
import { getYtClient } from "@/music/ytm/client";
import { normalizeYouTubeMusicTrack } from "@/music/normalize";
import type { Track } from "@/types/music";

export const runtime = "nodejs";

const MAX_PROMPT_CHARS = 200;
const MAX_LIST_PARAM_CHARS = 500;
const MAX_SEED_TRACKS = 3;
const MAX_SEED_ARTISTS = 3;
const MAX_AVOID_TRACKS = 20;
const MAX_ARTIST_NAME_CHARS = 60;
const MAX_TRACKS_PER_ARTIST = 2;
const TARGET_TRACK_COUNT = 20;
const YTM_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

type VibeMode = "auto" | "mood";
type BucketName = "discovery" | "artist" | "mood";

function getSearchQueriesForPrompt(prompt: string): string[] {
  const p = prompt.toLowerCase();
  const queries: string[] = [];

  if (p.includes("galau") || p.includes("sedih") || p.includes("patah hati") || p.includes("sad")) {
    queries.push(`${prompt} lagu`);
    queries.push("Lagu Galau Indonesia Populer");
    queries.push("Nostalgia Lagu Galau 2000an");
  } else if (p.includes("ngopi") || p.includes("kopi") || p.includes("lofi") || p.includes("chill") || p.includes("santai")) {
    queries.push(`${prompt} chill`);
    queries.push("Lofi Coffee Beats Santai");
    queries.push("Pop Akustik Indonesia Santai");
  } else if (p.includes("workout") || p.includes("gym") || p.includes("semangat") || p.includes("lari") || p.includes("fitness")) {
    queries.push(`${prompt} workout`);
    queries.push("Workout Motivation EDM Gym Hits");
    queries.push("Lagu Semangat Olahraga Beats");
  } else if (p.includes("night drive") || p.includes("drive") || p.includes("mobil") || p.includes("jalan malam")) {
    queries.push(`${prompt} songs`);
    queries.push("Night Drive Songs Chill Hits");
    queries.push("City Pop Chill Night Drive");
  } else if (p.includes("hujan") || p.includes("rain") || p.includes("syahdu")) {
    queries.push(`${prompt} lagu`);
    queries.push("Lagu Suasana Hujan Menenangkan");
    queries.push("Rainy Day Acoustic Vibes");
  } else if (p.includes("malam") || p.includes("senja") || p.includes("indie")) {
    queries.push("Lagu Pop Indie Indonesia Santai");
    queries.push("Lagu Akustik Indonesia Populer");
    queries.push(`${prompt} lagu`);
  } else if (p.includes("pagi") || p.includes("ceria")) {
    queries.push("Lagu Pop Indonesia Semangat Pagi");
    queries.push("Feel Good Pop Hits");
    queries.push(`${prompt} lagu`);
  } else if (p.includes("fokus") || p.includes("kerja") || p.includes("produktif") || p.includes("focus")) {
    queries.push("Lofi Chill Beats Study Focus");
    queries.push("Indie Pop Akustik Fokus Kerja");
    queries.push(`${prompt} lagu`);
  } else {
    queries.push(`${prompt} lagu`);
    queries.push(prompt);
  }

  return queries;
}

function getMoodBridgeHint(prompt: string): string {
  const p = prompt.toLowerCase();
  if (p.includes("galau") || p.includes("sedih") || p.includes("patah hati") || p.includes("sad")) {
    return "galau akustik";
  }
  if (p.includes("ngopi") || p.includes("kopi") || p.includes("lofi") || p.includes("chill") || p.includes("santai")) {
    return "chill akustik";
  }
  if (p.includes("workout") || p.includes("gym") || p.includes("semangat") || p.includes("lari") || p.includes("upbeat")) {
    return "upbeat";
  }
  if (p.includes("night drive") || p.includes("drive") || p.includes("jalan malam")) {
    return "night drive";
  }
  if (p.includes("hujan") || p.includes("rain") || p.includes("syahdu")) {
    return "akustik syahdu";
  }
  if (p.includes("fokus") || p.includes("kerja") || p.includes("focus") || p.includes("belajar")) {
    return "chill";
  }
  return prompt.split(/\s+/).slice(0, 2).join(" ").slice(0, 28);
}

function parseYtmIdList(raw: string | null, limit: number): string[] {
  if (!raw) return [];
  const unique = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    const candidate = trimmed.startsWith("ytm:") ? trimmed.slice(4) : trimmed;
    if (YTM_ID_REGEX.test(candidate)) {
      unique.add(candidate);
      if (unique.size >= limit) break;
    }
  }
  return Array.from(unique);
}

function parseArtistList(raw: string | null, limit: number): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_ARTIST_NAME_CHARS);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeArtistKey(raw: string): string {
  return raw
    .split(/[,&]|feat\.?|ft\.?/i)[0]
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\s*VEVO$/i, "")
    .trim()
    .toLowerCase();
}

function extractVideoId(track: Track): string {
  if (track.providerTrackId && YTM_ID_REGEX.test(track.providerTrackId)) {
    return track.providerTrackId;
  }
  if (track.id.startsWith("ytm:")) return track.id.slice(4);
  return track.id;
}

function normalizeUpNextTrack(item: any): Track | null {
  const rawId =
    typeof item?.id === "string"
      ? item.id
      : typeof item?.video_id === "string"
        ? item.video_id
        : "";
  if (!YTM_ID_REGEX.test(rawId)) return null;

  const title =
    (typeof item?.title?.text === "string" ? item.title.text : "") ||
    (typeof item?.title === "string" ? item.title : "");
  const artist =
    (typeof item?.author?.text === "string" ? item.author.text : "") ||
    (typeof item?.author?.name === "string" ? item.author.name : "") ||
    (typeof item?.author === "string" ? item.author : "") ||
    (Array.isArray(item?.artists) && typeof item.artists[0]?.name === "string" ? item.artists[0].name : "");

  if (!title || !artist) return null;

  const artworkUrl = item?.thumbnail?.[0]?.url || item?.thumbnails?.[0]?.url;

  let durationSeconds: number | undefined;
  if (typeof item?.duration?.seconds === "number") {
    durationSeconds = item.duration.seconds;
  } else if (typeof item?.duration?.text === "string") {
    const timeParts = item.duration.text.split(":").map(Number);
    if (timeParts.every((n: number) => Number.isFinite(n))) {
      if (timeParts.length === 2) durationSeconds = timeParts[0] * 60 + timeParts[1];
      else if (timeParts.length === 3) durationSeconds = timeParts[0] * 3600 + timeParts[1] * 60 + timeParts[2];
    }
  }

  return {
    id: `ytm:${rawId}`,
    title,
    artist,
    artworkUrl,
    duration: durationSeconds,
    provider: "ytm",
    providerTrackId: rawId,
    availability: "PLAYABLE",
    stream: { type: "resolver" },
  };
}

const JUNK_TITLE_OR_ARTIST_PATTERNS = [
  "full album",
  "kompilasi",
  "1 hour",
  "non stop",
  "nonstop",
  "background music",
  "latarbelakang",
  "bgm",
  "music for ",
  "musik makan malam",
  "suara alam",
  "white noise",
  "sleep sounds",
  "sex music",
  "hot sex",
  "guru woof",
];

function isEligibleTrack(track: Track, avoidSet: Set<string>): boolean {
  if (!track.id || !track.title || !track.artist) return false;
  const videoId = extractVideoId(track);
  if (avoidSet.has(videoId) || avoidSet.has(track.id)) return false;

  const lowerTitle = track.title.toLowerCase();
  const lowerArtist = track.artist.toLowerCase().trim();
  if (!lowerArtist || lowerArtist === "unknown artist") return false;

  const combined = `${lowerTitle} ${lowerArtist}`;
  for (const bad of JUNK_TITLE_OR_ARTIST_PATTERNS) {
    if (combined.includes(bad)) return false;
  }

  if (track.duration && (track.duration > 600 || track.duration < 75)) {
    return false;
  }
  return true;
}

function matchesSeedArtist(trackArtist: string, seedArtist: string): boolean {
  const seedKey = normalizeArtistKey(seedArtist);
  if (!seedKey) return false;
  const fullLower = trackArtist.toLowerCase();
  const primaryKey = normalizeArtistKey(trackArtist);
  return (
    primaryKey === seedKey ||
    fullLower.includes(seedKey) ||
    (primaryKey.length >= 3 && seedKey.includes(primaryKey))
  );
}

function roundRobinMerge<T>(lists: T[][]): T[] {
  const merged: T[] = [];
  const maxLen = lists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      if (i < list.length) merged.push(list[i]);
    }
  }
  return merged;
}

function windowedShuffle<T>(items: T[], windowSize = 4): T[] {
  const out = [...items];
  for (let start = 0; start < out.length; start += windowSize) {
    const end = Math.min(out.length, start + windowSize);
    for (let i = end - 1; i > start; i--) {
      const j = start + Math.floor(Math.random() * (i - start + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const prompt = searchParams.get("prompt");
  const rawMode = searchParams.get("mode");
  const rawSeedTracks = searchParams.get("seedTracks");
  const rawSeedArtists = searchParams.get("seedArtists");
  const rawAvoid = searchParams.get("avoid");

  if (!prompt || prompt.trim().length < 2) {
    return NextResponse.json(
      { error: "Prompt is too short", tracks: [] },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cleanPrompt = prompt.trim();
  if (cleanPrompt.length > MAX_PROMPT_CHARS) {
    return NextResponse.json(
      { error: `Prompt exceeds maximum length of ${MAX_PROMPT_CHARS} characters`, tracks: [] },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (
    (rawSeedTracks && rawSeedTracks.length > MAX_LIST_PARAM_CHARS) ||
    (rawSeedArtists && rawSeedArtists.length > MAX_LIST_PARAM_CHARS) ||
    (rawAvoid && rawAvoid.length > MAX_LIST_PARAM_CHARS)
  ) {
    return NextResponse.json(
      { error: "Personalization parameter exceeds maximum length", tracks: [] },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const mode: VibeMode = rawMode === "auto" ? "auto" : "mood";
  const seedTracks = parseYtmIdList(rawSeedTracks, MAX_SEED_TRACKS);
  const seedArtists = parseArtistList(rawSeedArtists, MAX_SEED_ARTISTS);
  const avoidIds = parseYtmIdList(rawAvoid, MAX_AVOID_TRACKS);
  const avoidSet = new Set<string>(avoidIds);
  const seedTrackSet = new Set<string>(seedTracks);

  const isPersonalized = seedTracks.length > 0 || seedArtists.length > 0 || avoidIds.length > 0;
  const moodQueries = getSearchQueriesForPrompt(cleanPrompt).slice(0, isPersonalized ? 2 : 3);
  const moodHint = getMoodBridgeHint(cleanPrompt);

  try {
    const yt = await getYtClient();

    const discoveryPromises = seedTracks.map((videoId) =>
      yt.music.getUpNext(videoId).catch(() => null)
    );

    const activeSeedArtists = seedArtists.slice(0, 2);
    const artistQueries = activeSeedArtists.map((artist) =>
      mode === "mood" && moodHint ? `${artist} ${moodHint}` : artist
    );
    const artistPromises = artistQueries.map((q) =>
      yt.music.search(q, { type: "song" }).catch(() => null)
    );

    const moodPromises = moodQueries.map((q) =>
      yt.music.search(q, { type: "song" }).catch(() => null)
    );

    const [discoveryResults, artistResults, moodResults] = await Promise.all([
      Promise.all(discoveryPromises),
      Promise.all(artistPromises),
      Promise.all(moodPromises),
    ]);

    const allRawResults = [...discoveryResults, ...artistResults, ...moodResults];
    if (allRawResults.length > 0 && allRawResults.every((r) => r === null)) {
      return NextResponse.json(
        { error: "Failed to generate vibe tracks", tracks: [] },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const discoveryLists: Track[][] = discoveryResults.map((res) => {
      if (!res) return [];
      const contents = (res.contents || []) as any[];
      const tracks: Track[] = [];
      for (const item of contents) {
        const track = normalizeUpNextTrack(item);
        if (!track) continue;
        if (seedTrackSet.has(extractVideoId(track))) continue;
        if (isEligibleTrack(track, avoidSet)) tracks.push(track);
      }
      return tracks;
    });

    const extractSongs = (
      results: any[],
      expectedArtists?: string[]
    ): Track[][] =>
      results.map((res, idx) => {
        if (!res) return [];
        const songs = (res.songs?.contents || []) as any[];
        const expectedArtist = expectedArtists?.[idx];
        const tracks: Track[] = [];
        for (const raw of songs) {
          const track = normalizeYouTubeMusicTrack(raw);
          if (!isEligibleTrack(track, avoidSet)) continue;
          if (expectedArtist && !matchesSeedArtist(track.artist, expectedArtist)) continue;
          tracks.push(track);
        }
        return tracks;
      });

    const discoveryPool = windowedShuffle(roundRobinMerge(discoveryLists), 4);
    const artistPool = windowedShuffle(roundRobinMerge(extractSongs(artistResults, activeSeedArtists)), 4);
    const moodPool = windowedShuffle(roundRobinMerge(extractSongs(moodResults)), 4);

    const pools: Record<BucketName, Track[]> = {
      discovery: discoveryPool,
      artist: artistPool,
      mood: moodPool,
    };

    const quotas: Record<BucketName, number> = !isPersonalized
      ? { discovery: 0, artist: 0, mood: TARGET_TRACK_COUNT }
      : mode === "auto"
        ? { discovery: 11, artist: 6, mood: 3 }
        : { mood: 10, discovery: 6, artist: 4 };

    const pattern: BucketName[] = !isPersonalized
      ? ["mood"]
      : mode === "auto"
        ? ["discovery", "artist", "discovery", "mood", "artist", "discovery"]
        : ["mood", "discovery", "mood", "artist", "discovery", "mood"];

    const assembled: Track[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const artistCounts = new Map<string, number>();
    const takenPerBucket: Record<BucketName, number> = { discovery: 0, artist: 0, mood: 0 };
    let lastArtistKey = "";

    const pullOneFromPool = (bucket: BucketName): boolean => {
      const pool = pools[bucket];
      let fallbackIdx = -1;

      for (let i = 0; i < pool.length; i++) {
        const track = pool[i];
        const videoId = extractVideoId(track);
        const titleKey = `${track.title.toLowerCase()} - ${track.artist.toLowerCase()}`;
        if (seenIds.has(track.id) || seenIds.has(videoId) || seenTitles.has(titleKey)) {
          continue;
        }
        const artistKey = normalizeArtistKey(track.artist);
        const count = artistKey ? artistCounts.get(artistKey) || 0 : 0;
        if (artistKey && count >= MAX_TRACKS_PER_ARTIST) {
          continue;
        }

        if (artistKey && artistKey === lastArtistKey) {
          if (fallbackIdx === -1) fallbackIdx = i;
          continue;
        }

        pool.splice(i, 1);
        seenIds.add(track.id);
        seenIds.add(videoId);
        seenTitles.add(titleKey);
        if (artistKey) artistCounts.set(artistKey, count + 1);
        lastArtistKey = artistKey;
        assembled.push(track);
        takenPerBucket[bucket]++;
        return true;
      }

      if (fallbackIdx !== -1) {
        const [track] = pool.splice(fallbackIdx, 1);
        const videoId = extractVideoId(track);
        const titleKey = `${track.title.toLowerCase()} - ${track.artist.toLowerCase()}`;
        const artistKey = normalizeArtistKey(track.artist);
        seenIds.add(track.id);
        seenIds.add(videoId);
        seenTitles.add(titleKey);
        if (artistKey) artistCounts.set(artistKey, (artistCounts.get(artistKey) || 0) + 1);
        lastArtistKey = artistKey;
        assembled.push(track);
        takenPerBucket[bucket]++;
        return true;
      }

      return false;
    };

    let madeProgress = true;
    while (assembled.length < TARGET_TRACK_COUNT && madeProgress) {
      madeProgress = false;
      for (const bucket of pattern) {
        if (assembled.length >= TARGET_TRACK_COUNT) break;
        if (takenPerBucket[bucket] >= quotas[bucket]) continue;
        if (pullOneFromPool(bucket)) {
          madeProgress = true;
        }
      }
    }

    const backfillOrder: BucketName[] =
      mode === "auto" ? ["discovery", "artist", "mood"] : ["mood", "discovery", "artist"];
    let backfillProgress = true;
    while (assembled.length < TARGET_TRACK_COUNT && backfillProgress) {
      backfillProgress = false;
      for (const bucket of backfillOrder) {
        if (assembled.length >= TARGET_TRACK_COUNT) break;
        if (pullOneFromPool(bucket)) {
          backfillProgress = true;
        }
      }
    }

    const personalizedUsed = takenPerBucket.discovery > 0 || takenPerBucket.artist > 0;
    const cacheControl =
      isPersonalized || assembled.length === 0
        ? "private, no-store"
        : "public, s-maxage=300, stale-while-revalidate=600";

    return NextResponse.json(
      {
        vibe: cleanPrompt,
        mode,
        tracks: assembled,
        total: assembled.length,
        personalized: personalizedUsed,
        seedArtistsUsed: personalizedUsed ? seedArtists.slice(0, 3) : [],
        mixBreakdown: takenPerBucket,
      },
      {
        headers: {
          "Cache-Control": cacheControl,
        },
      }
    );
  } catch (err) {
    console.error("[API /api/vibe]", err);
    return NextResponse.json(
      { error: "Failed to generate vibe tracks", tracks: [] },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
