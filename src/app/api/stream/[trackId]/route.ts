import { NextRequest, NextResponse } from "next/server";
import { audiusProvider } from "@/music/audius/provider";
import { maskStreamUrl } from "@/audio/vault";
import {
  buildResolverStreamUrl,
  getResolverApiKey,
  getResolverAuthHeaders,
  getResolverBaseUrl,
  getStreamSigningSecret,
  isCrossSiteMediaRequest,
  resolveSignedStreamUrlFromResolver,
} from "@/audio/resolver-auth";

export const runtime = "nodejs";

const YTM_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const AUDIUS_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const RANGE_HEADER_REGEX = /^bytes=\d*-\d*(?:,\s*\d*-\d*)*$/;
const SAFE_AUDIO_MIME_REGEX = /^(?:audio\/[a-z0-9.+-]+|video\/mp4|application\/octet-stream)$/;
const MAX_STREAM_CACHE_ENTRIES = 500;
const MAX_PROXY_AUDIO_BYTES = 50 * 1024 * 1024;

interface CachedStream {
  url: string;
  mimeType: string;
  itag: number;
  duration?: number;
  expiresAt: number;
}

const streamCache = new Map<string, CachedStream>();

function pruneStreamCache(now: number) {
  for (const [key, entry] of streamCache) {
    if (now >= entry.expiresAt) {
      streamCache.delete(key);
    }
  }
  while (streamCache.size >= MAX_STREAM_CACHE_ENTRIES) {
    const oldest = streamCache.keys().next().value;
    if (!oldest) break;
    streamCache.delete(oldest);
  }
}

async function getStreamUrlForYtm(videoId: string, forceRefresh = false): Promise<{ url: string; duration?: number } | null> {
  const now = Date.now();
  const cached = streamCache.get(videoId);
  if (!forceRefresh && cached && now < cached.expiresAt) {
    return { url: cached.url, duration: cached.duration };
  }
  if (cached && now >= cached.expiresAt) {
    streamCache.delete(videoId);
  }

  const resolverServiceUrl = getResolverBaseUrl();
  if (resolverServiceUrl) {
    try {
      const res = await fetch(
        `${resolverServiceUrl}/resolve?id=${encodeURIComponent(videoId)}${forceRefresh ? "&refresh=1" : ""}`,
        {
          headers: getResolverAuthHeaders(),
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        }
      );
      if (res.ok) {
        const parsed = await res.json();
        if (typeof parsed?.url === "string" && parsed.url.length > 0) {
          pruneStreamCache(now);
          streamCache.set(videoId, {
            url: parsed.url,
            mimeType: typeof parsed.mimeType === "string" ? parsed.mimeType : "audio/mp4",
            itag: typeof parsed.itag === "number" ? parsed.itag : 140,
            duration: typeof parsed.duration === "number" ? parsed.duration : undefined,
            // The resolver signs URLs for 10 minutes, not two hours.
            expiresAt: Math.min(
              now + 5 * 60 * 1000,
              parsed.expiresAt ? Number(parsed.expiresAt) * 1000 - 30000 : now + 60000
            ),
          });
          return { url: parsed.url, duration: parsed.duration };
        }
      } else {
        console.warn(`[getStreamUrlForYtm] Python resolver returned status ${res.status}`);
      }
    } catch (err) {
      console.error("[getStreamUrlForYtm] Python resolver error:", err);
    }
  }

  return null;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
) {
  if (isCrossSiteMediaRequest(req)) {
    return NextResponse.json(
      { error: "Cross-site requests are not allowed" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const { trackId } = await params;

  if (!trackId) {
    return NextResponse.json({ error: "Missing trackId" }, { status: 400 });
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trackId);
  } catch {
    return NextResponse.json({ error: "Invalid trackId encoding" }, { status: 400 });
  }

  const parts = decoded.split(":");
  let provider = parts.length > 1 ? parts[0] : null;
  const providerTrackId = parts.length > 1 ? parts.slice(1).join(":") : decoded;

  const searchParams = req.nextUrl.searchParams;
  if (!provider) {
    provider = searchParams.get("provider") || "ytm";
  }

  if (provider !== "ytm" && provider !== "audius") {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });
  }

  const isValidTrackId =
    provider === "ytm"
      ? YTM_ID_REGEX.test(providerTrackId)
      : AUDIUS_ID_REGEX.test(providerTrackId);
  if (!isValidTrackId) {
    return NextResponse.json({ error: "Invalid trackId format" }, { status: 400 });
  }

  const forceRefresh = searchParams.get("refresh") === "1";

  try {
    // 1. Direct audio streaming (redirects by default; proxy=1 only when explicitly requested)
    if (searchParams.get("audio") === "true" || searchParams.get("play") === "true") {
      const resolverBase = getResolverBaseUrl();
      const isProxy = searchParams.get("proxy") === "1";

      if (provider === "ytm" && !resolverBase) {
        return NextResponse.json(
          { error: "Stream resolver is not configured" },
          { status: 503, headers: { "Cache-Control": "private, no-store" } }
        );
      }

      if (provider === "ytm" && resolverBase && !isProxy) {
        let redirectUrl: string | null;
        if (getStreamSigningSecret()) {
          redirectUrl = buildResolverStreamUrl(resolverBase, providerTrackId, { forceRefresh });
        } else if (getResolverApiKey()) {
          redirectUrl = await resolveSignedStreamUrlFromResolver(resolverBase, providerTrackId, forceRefresh);
        } else {
          redirectUrl = buildResolverStreamUrl(resolverBase, providerTrackId, { forceRefresh });
        }

        if (!redirectUrl) {
          return NextResponse.json(
            { error: "Stream unavailable" },
            { status: 502, headers: { "Cache-Control": "private, no-store" } }
          );
        }

        return NextResponse.redirect(redirectUrl, {
          status: 307,
          headers: {
            "Cache-Control": "private, no-store",
          },
        });
      }

      if (provider === "audius" && !isProxy) {
        const source = await audiusProvider.getStream(providerTrackId);
        if (!source?.url) {
          return NextResponse.json(
            { error: "Stream unavailable" },
            { status: 404, headers: { "Cache-Control": "private, no-store" } }
          );
        }
        return NextResponse.redirect(source.url, {
          status: 307,
          headers: {
            "Cache-Control": "private, no-store",
          },
        });
      }

      const rawRange = req.headers.get("range");
      const range =
        rawRange && rawRange.length <= 128 && RANGE_HEADER_REGEX.test(rawRange.trim())
          ? rawRange.trim()
          : null;
      const forwardHeaders: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        Accept: "*/*",
      };
      if (range) {
        forwardHeaders["Range"] = range;
      }

      let streamFetchUrl: string | null = null;
      const requestHeaders = provider === "ytm" ? getResolverAuthHeaders(forwardHeaders) : forwardHeaders;

      if (provider === "ytm" && resolverBase) {
        streamFetchUrl = buildResolverStreamUrl(resolverBase, providerTrackId, { forceRefresh });
      } else {
        let streamUrl: string | null = null;
        if (provider === "ytm") {
          const resolved = await getStreamUrlForYtm(providerTrackId, forceRefresh);
          streamUrl = resolved?.url || null;
        } else if (provider === "audius") {
          const source = await audiusProvider.getStream(providerTrackId);
          streamUrl = source?.url || null;
        }

        if (!streamUrl) {
          return NextResponse.json(
            { error: "Stream unavailable" },
            { status: 404, headers: { "Cache-Control": "private, no-store" } }
          );
        }
        streamFetchUrl = streamUrl;
      }

      const fetchAudio = async (url: string) => {
        const controller = new AbortController();
        // Limit only the wait for headers, not the duration of the song.
        const timer = setTimeout(() => controller.abort(), 40000);
        try {
          return await fetch(url, {
            headers: requestHeaders,
            cache: "no-store",
            signal: AbortSignal.any([req.signal, controller.signal]),
          });
        } finally {
          clearTimeout(timer);
        }
      };
      let streamRes = await fetchAudio(streamFetchUrl);

      // Upstream recovery: If audio fetch failed, clear cache and retry once with force-refresh
      if ([401, 403, 404, 410, 502].includes(streamRes.status) && provider === "ytm") {
        console.warn(`[API /stream] Upstream audio fetch failed (${streamRes.status}), retrying...`);
        await streamRes.body?.cancel();
        streamCache.delete(providerTrackId);
        if (resolverBase) {
          streamFetchUrl = buildResolverStreamUrl(resolverBase, providerTrackId, { forceRefresh: true });
        } else {
          const retryResolved = await getStreamUrlForYtm(providerTrackId, true);
          if (retryResolved?.url) {
            streamFetchUrl = retryResolved.url;
          }
        }
        streamRes = await fetchAudio(streamFetchUrl);
      }

      const upstreamLengthHeader = streamRes.headers.get("content-length");
      const upstreamLength = upstreamLengthHeader ? Number(upstreamLengthHeader) : NaN;
      if (Number.isFinite(upstreamLength) && upstreamLength > MAX_PROXY_AUDIO_BYTES) {
        await streamRes.body?.cancel();
        return NextResponse.json(
          { error: "Audio stream exceeds maximum proxy size" },
          { status: 413, headers: { "Cache-Control": "private, no-store" } }
        );
      }

      const rawContentType = (streamRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      const safeContentType = SAFE_AUDIO_MIME_REGEX.test(rawContentType) ? rawContentType : "audio/mp4";

      const responseHeaders = new Headers();
      responseHeaders.set("Content-Type", safeContentType);
      responseHeaders.set("Accept-Ranges", "bytes");
      responseHeaders.set("Cache-Control", "private, no-store");
      responseHeaders.set("Vary", "Range");
      responseHeaders.set("X-Content-Type-Options", "nosniff");
      responseHeaders.set("Content-Security-Policy", "sandbox");
      if (streamRes.headers.has("retry-after")) {
        responseHeaders.set("Retry-After", streamRes.headers.get("retry-after")!);
      }

      if (streamRes.headers.get("content-range")) {
        responseHeaders.set("Content-Range", streamRes.headers.get("content-range")!);
      }

      const contentEncoding = (streamRes.headers.get("content-encoding") || "").trim().toLowerCase();
      if (upstreamLengthHeader && (!contentEncoding || contentEncoding === "identity")) {
        responseHeaders.set("Content-Length", upstreamLengthHeader);
      }

      return new Response(streamRes.body, {
        status: streamRes.status,
        headers: responseHeaders,
      });
    }

    // 2. Metadata / pre-warm response: resolves stream URL and returns JSON
    let streamUrl: string | null = null;
    let trackDuration: number | undefined = undefined;

    if (provider === "ytm") {
      const resolved = await getStreamUrlForYtm(providerTrackId, forceRefresh);
      streamUrl = resolved?.url || null;
      trackDuration = resolved?.duration;
    } else if (provider === "audius") {
      const source = await audiusProvider.getStream(providerTrackId);
      streamUrl = source?.url || null;
    }

    if (!streamUrl) {
      return NextResponse.json(
        { error: "Stream unavailable" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const ticket = maskStreamUrl(streamUrl);

    return NextResponse.json(
      {
        source: {
          url: `/stream-vault/stream?id=${encodeURIComponent(providerTrackId)}&vault=${ticket}`,
          type: "vault",
          provider,
          duration: trackDuration,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (err) {
    console.error("[API /stream]", err);
    return NextResponse.json(
      { error: "Stream resolution failed" },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
