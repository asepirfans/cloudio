export interface ArtworkPalette {
  accentHex: string;
  accentRgb: string;
  secondaryRgb: string;
  softTextHex: string;
  deepHex: string;
  isDynamic: boolean;
}

export const DEFAULT_ARTWORK_PALETTE: ArtworkPalette = {
  accentHex: "#42b4ec",
  accentRgb: "66, 180, 236",
  secondaryRgb: "48, 132, 182",
  softTextHex: "#8ccff0",
  deepHex: "#162129",
  isDynamic: false,
};

const MAX_CACHE_ENTRIES = 120;
const paletteCache = new Map<string, ArtworkPalette>();
const inflightRequests = new Map<string, Promise<ArtworkPalette>>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;

  return [h, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function extractPaletteFromPixels(rgba: Uint8ClampedArray | number[]): ArtworkPalette {
  const BIN_COUNT = 24;
  const bins = Array.from({ length: BIN_COUNT }, () => ({
    weight: 0,
    sinH: 0,
    cosH: 0,
    sSum: 0,
    lSum: 0,
  }));

  let totalValid = 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 128) continue;

    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);

    if (l < 0.12 || l > 0.9 || s < 0.15) continue;

    const binIdx = Math.floor(((h % 360) + 360) % 360 / (360 / BIN_COUNT)) % BIN_COUNT;
    const lightScore = 1 - Math.abs(l - 0.52) * 1.35;
    const weight = (0.35 + s * 1.65) * Math.max(0.15, lightScore);

    const rad = (h * Math.PI) / 180;
    const bucket = bins[binIdx];
    bucket.weight += weight;
    bucket.sinH += Math.sin(rad) * weight;
    bucket.cosH += Math.cos(rad) * weight;
    bucket.sSum += s * weight;
    bucket.lSum += l * weight;
    totalValid++;
  }

  if (totalValid < 6) {
    return DEFAULT_ARTWORK_PALETTE;
  }

  const ranked = bins
    .map((bucket, idx) => ({ bucket, idx }))
    .filter((item) => item.bucket.weight > 0)
    .sort((a, b) => b.bucket.weight - a.bucket.weight);

  if (ranked.length === 0) return DEFAULT_ARTWORK_PALETTE;

  const primary = ranked[0].bucket;
  const primaryHue = ((Math.atan2(primary.sinH, primary.cosH) * 180) / Math.PI + 360) % 360;
  const rawSat = primary.sSum / primary.weight;
  const rawLight = primary.lSum / primary.weight;

  const accentSat = clamp(rawSat * 0.85, 0.36, 0.66);
  const accentLight = clamp(rawLight, 0.56, 0.66);
  const [ar, ag, ab] = hslToRgb(primaryHue, accentSat, accentLight);

  const [sr, sg, sb] = hslToRgb(primaryHue, clamp(accentSat * 0.8, 0.3, 0.58), 0.76);

  const [dr, dg, db] = hslToRgb(primaryHue, clamp(accentSat * 0.5, 0.2, 0.38), 0.13);

  let secondaryHue = (primaryHue + 26) % 360;
  let secondarySat = clamp(accentSat * 0.8, 0.32, 0.6);
  for (let i = 1; i < ranked.length; i++) {
    const cand = ranked[i].bucket;
    if (cand.weight < primary.weight * 0.2) break;
    const candHue = ((Math.atan2(cand.sinH, cand.cosH) * 180) / Math.PI + 360) % 360;
    const diff = Math.min(Math.abs(candHue - primaryHue), 360 - Math.abs(candHue - primaryHue));
    if (diff >= 35) {
      secondaryHue = candHue;
      secondarySat = clamp((cand.sSum / cand.weight) * 0.8, 0.32, 0.6);
      break;
    }
  }
  const [r2, g2, b2] = hslToRgb(secondaryHue, secondarySat, 0.5);

  return {
    accentHex: rgbToHex(ar, ag, ab),
    accentRgb: `${ar}, ${ag}, ${ab}`,
    secondaryRgb: `${r2}, ${g2}, ${b2}`,
    softTextHex: rgbToHex(sr, sg, sb),
    deepHex: rgbToHex(dr, dg, db),
    isDynamic: true,
  };
}

function setCachedPalette(url: string, palette: ArtworkPalette) {
  if (paletteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = paletteCache.keys().next().value;
    if (oldestKey) paletteCache.delete(oldestKey);
  }
  paletteCache.set(url, palette);
}

export function getCachedArtworkPalette(url?: string | null): ArtworkPalette | null {
  if (!url) return null;
  return paletteCache.get(url) ?? null;
}

export async function extractArtworkPalette(url?: string | null): Promise<ArtworkPalette> {
  if (!url || typeof window === "undefined" || typeof document === "undefined") {
    return DEFAULT_ARTWORK_PALETTE;
  }

  const cached = paletteCache.get(url);
  if (cached) return cached;

  const existing = inflightRequests.get(url);
  if (existing) return existing;

  const promise = new Promise<ArtworkPalette>((resolve) => {
    let settled = false;
    const finish = (palette: ArtworkPalette) => {
      if (settled) return;
      settled = true;
      setCachedPalette(url, palette);
      inflightRequests.delete(url);
      resolve(palette);
    };

    const timeout = window.setTimeout(() => finish(DEFAULT_ARTWORK_PALETTE), 4000);

    try {
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.decoding = "async";

      img.onload = () => {
        window.clearTimeout(timeout);
        try {
          const size = 24;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) {
            finish(DEFAULT_ARTWORK_PALETTE);
            return;
          }
          ctx.drawImage(img, 0, 0, size, size);
          const pixels = ctx.getImageData(0, 0, size, size).data;
          finish(extractPaletteFromPixels(pixels));
        } catch {
          finish(DEFAULT_ARTWORK_PALETTE);
        }
      };

      img.onerror = () => {
        window.clearTimeout(timeout);
        finish(DEFAULT_ARTWORK_PALETTE);
      };

      img.src = url;
    } catch {
      window.clearTimeout(timeout);
      finish(DEFAULT_ARTWORK_PALETTE);
    }
  });

  inflightRequests.set(url, promise);
  return promise;
}
