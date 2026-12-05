import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_LINES = 300;
const MAX_LINE_CHARS = 500;
const MAX_TOTAL_CHARS = 15000;
const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_MYMEMORY_LINES = 50;
const MYMEMORY_CONCURRENCY = 5;
const TARGET_LANG_REGEX = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

interface CachedTranslation {
  translated: string[];
  sourceLang: string;
  expiresAt: number;
}

// In-memory cache for translated lyrics with TTL and entry cap
const translationCache = new Map<string, CachedTranslation>();

function getCacheKey(lines: string[], targetLang: string): string {
  return createHash("sha256")
    .update(JSON.stringify({ targetLang: targetLang.toLowerCase(), lines }))
    .digest("hex");
}

function getSignalWithTimeout(reqSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return reqSignal ? AbortSignal.any([reqSignal, timeoutSignal]) : timeoutSignal;
}

function isCrossSiteRequest(req: NextRequest): boolean {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return true;
  }

  const origin = req.headers.get("origin");
  if (origin) {
    const requestHost = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
    if (requestHost) {
      try {
        if (new URL(origin).host.toLowerCase() !== requestHost) {
          return true;
        }
      } catch {
        return true;
      }
    }
  }

  return false;
}

function pruneExpiredCache(now: number) {
  for (const [key, entry] of translationCache) {
    if (now >= entry.expiresAt) {
      translationCache.delete(key);
    }
  }
}

async function translateViaGoogle(
  textToTranslate: string,
  targetLang: string,
  reqSignal?: AbortSignal
): Promise<{ translatedLines: string[]; sourceLang: string }> {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", "auto");
  url.searchParams.set("tl", targetLang);
  url.searchParams.set("dt", "t");

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      "User-Agent": "Mozilla/5.0",
    },
    body: new URLSearchParams({ q: textToTranslate }).toString(),
    cache: "no-store",
    signal: getSignalWithTimeout(reqSignal, 10000),
  });

  if (!res.ok) {
    throw new Error(`Google Translate HTTP ${res.status}`);
  }

  const data = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error("Unexpected Google Translate payload");
  }

  const translatedCombined = data[0]
    .map((chunk: unknown) => (Array.isArray(chunk) && typeof chunk[0] === "string" ? chunk[0] : ""))
    .join("");

  return {
    translatedLines: translatedCombined.split("\n"),
    sourceLang: typeof data[2] === "string" && data[2] ? data[2] : "en",
  };
}

async function translateViaMyMemory(
  items: { idx: number; text: string }[],
  targetLang: string,
  reqSignal?: AbortSignal
): Promise<{ results: { idx: number; text: string }[]; translatedCount: number }> {
  const boundedItems = items.slice(0, MAX_MYMEMORY_LINES);
  const results: { idx: number; text: string }[] = new Array(boundedItems.length);
  const budgetSignal = getSignalWithTimeout(reqSignal, 15000);
  let cursor = 0;
  let translatedCount = 0;

  const worker = async () => {
    while (cursor < boundedItems.length) {
      if (budgetSignal.aborted) break;
      const current = cursor++;
      const item = boundedItems[current];
      try {
        const u = new URL("https://api.mymemory.translated.net/get");
        u.searchParams.set("q", item.text);
        u.searchParams.set("langpair", `en|${targetLang}`);

        const r = await fetch(u.toString(), {
          cache: "no-store",
          signal: getSignalWithTimeout(budgetSignal, 5000),
        });
        if (r.ok) {
          const j = await r.json();
          const translatedText = j?.responseData?.translatedText;
          if (typeof translatedText === "string" && translatedText.trim().length > 0) {
            translatedCount++;
            results[current] = { idx: item.idx, text: translatedText.trim() };
            continue;
          }
        }
      } catch {
        // Keep original line on single-line fallback error
      }
      results[current] = { idx: item.idx, text: item.text };
    }
  };

  const workerCount = Math.min(MYMEMORY_CONCURRENCY, boundedItems.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return {
    results: results.filter(Boolean),
    translatedCount,
  };
}

export async function POST(req: NextRequest) {
  if (isCrossSiteRequest(req)) {
    return NextResponse.json({ error: "Cross-site requests are not allowed" }, { status: 403 });
  }

  const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Request body too large" }, { status: 413 });
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const { lines, targetLang = "id" } = body as { lines?: unknown; targetLang?: unknown };

  if (typeof targetLang !== "string" || !TARGET_LANG_REGEX.test(targetLang)) {
    return NextResponse.json({ error: "Invalid targetLang format" }, { status: 400 });
  }

  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) {
    return NextResponse.json(
      { error: `lines must be a non-empty array of at most ${MAX_LINES} strings` },
      { status: 400 }
    );
  }

  let totalChars = 0;
  const nonEmptyItems: { idx: number; text: string }[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (typeof line !== "string") {
      return NextResponse.json({ error: "All lines entries must be strings" }, { status: 400 });
    }
    if (line.length > MAX_LINE_CHARS) {
      return NextResponse.json(
        { error: `Each line must be at most ${MAX_LINE_CHARS} characters` },
        { status: 400 }
      );
    }
    totalChars += line.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      return NextResponse.json(
        { error: `Total lyric length exceeds ${MAX_TOTAL_CHARS} characters` },
        { status: 400 }
      );
    }

    const clean = line.trim();
    if (clean.length > 0) {
      nonEmptyItems.push({ idx, text: clean });
    }
  }

  const now = Date.now();
  const cacheKey = getCacheKey(lines, targetLang);
  const cached = translationCache.get(cacheKey);
  if (cached) {
    if (now < cached.expiresAt) {
      return NextResponse.json(
        { translated: cached.translated, sourceLang: cached.sourceLang },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }
    translationCache.delete(cacheKey);
  }

  if (nonEmptyItems.length === 0) {
    return NextResponse.json(
      { translated: new Array<string>(lines.length).fill(""), sourceLang: "auto" },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }

  try {
    const textToTranslate = nonEmptyItems.map((item) => item.text).join("\n");
    const finalResult = new Array<string>(lines.length).fill("");
    let sourceLang = "en";
    let shouldCache = false;

    try {
      const googleRes = await translateViaGoogle(textToTranslate, targetLang, req.signal);
      sourceLang = googleRes.sourceLang;
      nonEmptyItems.forEach((item, i) => {
        finalResult[item.idx] = (googleRes.translatedLines[i] || "").trim();
      });
      shouldCache = true;
    } catch {
      if (req.signal?.aborted) {
        return NextResponse.json({ error: "Request aborted" }, { status: 499 });
      }
      // Tier 2 Fallback: bounded MyMemory Translation API with concurrency limit
      console.warn("[API /lyrics/translate] Google translate failed, activating MyMemory fallback...");
      const fallback = await translateViaMyMemory(nonEmptyItems, targetLang, req.signal);
      if (fallback.translatedCount === 0) {
        throw new Error("All translation engines failed");
      }
      for (const item of fallback.results) {
        finalResult[item.idx] = item.text;
      }
      // Preserve untouched lines beyond MAX_MYMEMORY_LINES if any
      for (let i = MAX_MYMEMORY_LINES; i < nonEmptyItems.length; i++) {
        finalResult[nonEmptyItems[i].idx] = nonEmptyItems[i].text;
      }
      sourceLang = "en";
      shouldCache = fallback.translatedCount > 0;
    }

    const responsePayload = {
      translated: finalResult,
      sourceLang,
    };

    if (shouldCache) {
      pruneExpiredCache(now);
      if (translationCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = translationCache.keys().next().value;
        if (oldestKey) translationCache.delete(oldestKey);
      }
      translationCache.set(cacheKey, {
        ...responsePayload,
        expiresAt: now + CACHE_TTL_MS,
      });
    }

    return NextResponse.json(responsePayload, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    console.error("[API /lyrics/translate]", err);
    return NextResponse.json({ error: "Translation failed" }, { status: 500 });
  }
}
