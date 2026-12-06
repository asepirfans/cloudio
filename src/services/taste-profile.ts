"use client";

import type { Track } from "@/types/music";

const TASTE_STORAGE_KEY = "cloudbeats_taste_profile_v1";
const SEARCH_HISTORY_KEY = "cloudbeats_search_history_v2";
export const TASTE_PROFILE_EVENT = "cloudbeats:taste-profile-updated";
const MAX_TRACK_ENTRIES = 120;
const MAX_ARTIST_ENTRIES = 80;
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
const YTM_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export interface TrackTasteEntry {
  track: Pick<Track, "id" | "title" | "artist" | "provider" | "providerTrackId" | "artworkUrl" | "duration">;
  plays: number;
  completes: number;
  skips: number;
  affinity: number;
  lastInteractedAt: number;
}

export interface ArtistTasteEntry {
  name: string;
  score: number;
  lastInteractedAt: number;
}

export interface TasteProfileData {
  tracks: Record<string, TrackTasteEntry>;
  artists: Record<string, ArtistTasteEntry>;
  recentTrackIds: string[];
}

export interface DjTasteSeeds {
  seedTrackIds: string[];
  seedArtists: string[];
  avoidTrackIds: string[];
  topArtistLabels: string[];
  hasPersonalData: boolean;
}

function emptyProfile(): TasteProfileData {
  return { tracks: {}, artists: {}, recentTrackIds: [] };
}

function normalizeArtistKey(raw: string): string {
  return raw
    .split(/[,&]|feat\.?|ft\.?/i)[0]
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\s*VEVO$/i, "")
    .trim()
    .toLowerCase();
}

function cleanArtistDisplay(raw: string): string {
  return raw
    .split(/[,&]|feat\.?|ft\.?/i)[0]
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\s*VEVO$/i, "")
    .trim()
    .slice(0, 60);
}

export function extractYtmVideoId(track: Pick<Track, "id" | "provider" | "providerTrackId">): string | null {
  const candidate =
    track.providerTrackId ||
    (track.id.startsWith("ytm:") ? track.id.slice(4) : !track.id.includes(":") ? track.id : "");
  return YTM_ID_REGEX.test(candidate) ? candidate : null;
}

function decayFactor(lastAt: number, now: number): number {
  const age = Math.max(0, now - lastAt);
  return Math.pow(0.5, age / HALF_LIFE_MS);
}

function loadProfile(): TasteProfileData {
  if (typeof window === "undefined") return emptyProfile();
  try {
    const raw = localStorage.getItem(TASTE_STORAGE_KEY);
    if (!raw) return emptyProfile();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return emptyProfile();
    return {
      tracks: parsed.tracks && typeof parsed.tracks === "object" ? parsed.tracks : {},
      artists: parsed.artists && typeof parsed.artists === "object" ? parsed.artists : {},
      recentTrackIds: Array.isArray(parsed.recentTrackIds)
        ? parsed.recentTrackIds.filter((x: unknown): x is string => typeof x === "string").slice(0, 20)
        : [],
    };
  } catch {
    return emptyProfile();
  }
}

function saveProfile(profile: TasteProfileData) {
  if (typeof window === "undefined") return;
  try {
    const trackEntries = Object.entries(profile.tracks);
    if (trackEntries.length > MAX_TRACK_ENTRIES) {
      trackEntries.sort((a, b) => b[1].lastInteractedAt - a[1].lastInteractedAt);
      profile.tracks = Object.fromEntries(trackEntries.slice(0, MAX_TRACK_ENTRIES));
    }

    const artistEntries = Object.entries(profile.artists);
    if (artistEntries.length > MAX_ARTIST_ENTRIES) {
      artistEntries.sort((a, b) => b[1].lastInteractedAt - a[1].lastInteractedAt);
      profile.artists = Object.fromEntries(artistEntries.slice(0, MAX_ARTIST_ENTRIES));
    }

    localStorage.setItem(TASTE_STORAGE_KEY, JSON.stringify(profile));
    if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent(TASTE_PROFILE_EVENT));
    }
  } catch {}
}

function upsertTrack(
  profile: TasteProfileData,
  track: Track,
  delta: { plays?: number; completes?: number; skips?: number; affinity?: number; artistDelta?: number },
  now = Date.now()
) {
  if (!track?.id || !track.title) return;
  const existing = profile.tracks[track.id];
  profile.tracks[track.id] = {
    track: {
      id: track.id,
      title: track.title,
      artist: track.artist || "Unknown Artist",
      provider: track.provider,
      providerTrackId: track.providerTrackId,
      artworkUrl: track.artworkUrl,
      duration: track.duration,
    },
    plays: (existing?.plays || 0) + (delta.plays || 0),
    completes: (existing?.completes || 0) + (delta.completes || 0),
    skips: (existing?.skips || 0) + (delta.skips || 0),
    affinity: (existing?.affinity || 0) + (delta.affinity || 0),
    lastInteractedAt: now,
  };

  const artistDisplay = cleanArtistDisplay(track.artist || "");
  const artistKey = normalizeArtistKey(track.artist || "");
  if (artistKey && artistDisplay && artistKey !== "unknown artist") {
    const prevArtist = profile.artists[artistKey];
    const decayedPrev = prevArtist ? prevArtist.score * decayFactor(prevArtist.lastInteractedAt, now) : 0;
    profile.artists[artistKey] = {
      name: artistDisplay,
      score: Math.max(-5, Math.min(100, decayedPrev + (delta.artistDelta || 0))),
      lastInteractedAt: now,
    };
  }

  const videoId = extractYtmVideoId(track);
  if (videoId && (delta.plays || delta.completes || delta.skips)) {
    profile.recentTrackIds = [
      videoId,
      ...profile.recentTrackIds.filter((id) => id !== videoId),
    ].slice(0, 20);
  }
}

export function recordTrackPlay(track: Track) {
  const profile = loadProfile();
  upsertTrack(profile, track, { plays: 1, artistDelta: 2.5 });
  saveProfile(profile);
}

export function recordTrackComplete(track: Track) {
  const profile = loadProfile();
  upsertTrack(profile, track, { completes: 1, artistDelta: 4.0 });
  saveProfile(profile);
}

export function recordTrackSkip(track: Track, listenedSec: number) {
  if (listenedSec >= 15) return;
  const profile = loadProfile();
  upsertTrack(profile, track, { skips: 1, artistDelta: -1.5 });
  saveProfile(profile);
}

export function recordTrackAffinity(track: Track, weight = 3) {
  const profile = loadProfile();
  upsertTrack(profile, track, { affinity: weight, artistDelta: weight });
  saveProfile(profile);
}

function readSearchHistorySeeds(): { tracks: Track[]; artists: string[] } {
  if (typeof window === "undefined") return { tracks: [], artists: [] };
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return { tracks: [], artists: [] };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { tracks: [], artists: [] };
    const tracks: Track[] = [];
    const artists: string[] = [];
    for (const item of parsed) {
      if (item?.type === "track" && item.track?.id) {
        tracks.push(item.track as Track);
      } else if (item?.type === "artist" && typeof item.artist?.name === "string") {
        artists.push(item.artist.name);
      }
    }
    return { tracks, artists };
  } catch {
    return { tracks: [], artists: [] };
  }
}

function pickWeightedSample<T>(items: { item: T; score: number }[], count: number, randomize: boolean): T[] {
  if (items.length <= count) return items.map((x) => x.item);
  if (!randomize) return items.slice(0, count).map((x) => x.item);

  const pool = items.slice(0, Math.min(items.length, count * 4));
  const remaining = [...pool];
  const chosen: T[] = [];

  while (chosen.length < count && remaining.length > 0) {
    const totalWeight = remaining.reduce((sum, entry) => sum + Math.max(0.5, entry.score), 0);
    let r = Math.random() * totalWeight;
    let pickIdx = 0;
    for (let i = 0; i < remaining.length; i++) {
      r -= Math.max(0.5, remaining[i].score);
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
    chosen.push(remaining[pickIdx].item);
    remaining.splice(pickIdx, 1);
  }
  return chosen;
}

export function buildDjTasteSeeds(options: {
  likedTracks?: Track[];
  playlistTracks?: Track[];
  offlineTracks?: Track[];
  currentTrackId?: string | null;
  randomize?: boolean;
  now?: number;
} = {}): DjTasteSeeds {
  const now = options.now ?? Date.now();
  const profile = loadProfile();
  const searchSeeds = readSearchHistorySeeds();

  const trackScores = new Map<string, { videoId: string; artistKey: string; score: number }>();
  const artistScores = new Map<string, { name: string; score: number }>();
  const avoidSet = new Set<string>();

  const bumpArtist = (rawName: string, delta: number) => {
    const key = normalizeArtistKey(rawName);
    const display = cleanArtistDisplay(rawName);
    if (!key || !display || key === "unknown artist") return;
    const prev = artistScores.get(key);
    artistScores.set(key, { name: prev?.name || display, score: (prev?.score || 0) + delta });
  };

  const bumpTrack = (track: Pick<Track, "id" | "artist" | "provider" | "providerTrackId">, delta: number) => {
    const videoId = extractYtmVideoId(track);
    if (!videoId) return;
    const artistKey = normalizeArtistKey(track.artist || "");
    const prev = trackScores.get(videoId);
    trackScores.set(videoId, {
      videoId,
      artistKey: prev?.artistKey || artistKey,
      score: (prev?.score || 0) + delta,
    });
  };

  for (const entry of Object.values(profile.tracks)) {
    const decay = decayFactor(entry.lastInteractedAt, now);
    const rawScore =
      entry.plays * 2.5 +
      entry.completes * 4.0 +
      entry.affinity * 1.5 -
      entry.skips * 3.0;
    const videoId = extractYtmVideoId(entry.track);

    if (videoId && entry.skips >= 2 && entry.completes === 0 && rawScore <= 0) {
      avoidSet.add(videoId);
      continue;
    }

    const weighted = rawScore * decay;
    if (weighted > 0.25) {
      bumpTrack(entry.track, weighted);
    }
  }

  for (const entry of Object.values(profile.artists)) {
    const weighted = entry.score * decayFactor(entry.lastInteractedAt, now);
    if (weighted > 0.25) {
      bumpArtist(entry.name, weighted);
    }
  }

  for (const tr of options.likedTracks || []) {
    bumpTrack(tr, 5.0);
    bumpArtist(tr.artist || "", 4.5);
  }
  for (const tr of options.offlineTracks || []) {
    bumpTrack(tr, 4.0);
    bumpArtist(tr.artist || "", 3.5);
  }
  for (const tr of options.playlistTracks || []) {
    bumpTrack(tr, 3.5);
    bumpArtist(tr.artist || "", 3.0);
  }

  for (const tr of searchSeeds.tracks) {
    bumpTrack(tr, 2.0);
    bumpArtist(tr.artist || "", 2.0);
  }
  for (const artistName of searchSeeds.artists) {
    bumpArtist(artistName, 2.5);
  }

  if (options.currentTrackId) {
    const curVid = extractYtmVideoId({
      id: options.currentTrackId,
      provider: "ytm",
      providerTrackId: options.currentTrackId.startsWith("ytm:")
        ? options.currentTrackId.slice(4)
        : options.currentTrackId,
    });
    if (curVid) avoidSet.add(curVid);
  }
  for (const recentId of profile.recentTrackIds.slice(0, 4)) {
    avoidSet.add(recentId);
  }

  const rankedTracks = Array.from(trackScores.values()).sort((a, b) => b.score - a.score);
  const diversifiedTracks: { item: string; score: number }[] = [];
  const seenSeedArtists = new Set<string>();
  for (const entry of rankedTracks) {
    if (entry.artistKey && seenSeedArtists.has(entry.artistKey)) continue;
    if (entry.artistKey) seenSeedArtists.add(entry.artistKey);
    diversifiedTracks.push({ item: entry.videoId, score: entry.score });
  }

  const rankedArtists = Array.from(artistScores.values())
    .filter((a) => a.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .map((a) => ({ item: a.name, score: a.score }));

  const seedTrackIds = pickWeightedSample(diversifiedTracks, 3, Boolean(options.randomize));
  const seedArtists = pickWeightedSample(rankedArtists, 3, Boolean(options.randomize));
  const topArtistLabels = rankedArtists.slice(0, 3).map((a) => a.item);

  return {
    seedTrackIds,
    seedArtists,
    avoidTrackIds: Array.from(avoidSet).slice(0, 15),
    topArtistLabels,
    hasPersonalData: seedTrackIds.length > 0 || seedArtists.length > 0,
  };
}
