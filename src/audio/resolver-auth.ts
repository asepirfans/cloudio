import { createHmac } from "crypto";
import type { NextRequest } from "next/server";

const DEFAULT_STREAM_TOKEN_TTL_SECONDS = 600; // 10 minutes
const MIN_STREAM_TOKEN_TTL_SECONDS = 60;
const MAX_STREAM_TOKEN_TTL_SECONDS = 3600;

export function getResolverBaseUrl(): string | null {
  const raw = (process.env.RESOLVER_SERVICE_URL || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  if (!raw.startsWith("https://") && !raw.startsWith("http://")) {
    return null;
  }
  return raw;
}

export function getResolverApiKey(): string | null {
  const key = (process.env.RESOLVER_API_KEY || "").trim();
  return key || null;
}

export function getStreamSigningSecret(): string | null {
  const secret = (process.env.STREAM_SECRET || process.env.RESOLVER_STREAM_SECRET || "").trim();
  return secret || null;
}

export function getStreamTokenTtlSeconds(): number {
  const raw = Number(
    process.env.STREAM_TOKEN_TTL ||
      process.env.RESOLVER_STREAM_TOKEN_TTL ||
      DEFAULT_STREAM_TOKEN_TTL_SECONDS
  );
  if (!Number.isFinite(raw)) return DEFAULT_STREAM_TOKEN_TTL_SECONDS;
  return Math.min(MAX_STREAM_TOKEN_TTL_SECONDS, Math.max(MIN_STREAM_TOKEN_TTL_SECONDS, Math.floor(raw)));
}

export function getResolverAuthHeaders(
  extraHeaders: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...extraHeaders };
  const apiKey = getResolverApiKey();
  if (apiKey) {
    headers["X-Resolver-Key"] = apiKey;
  }
  return headers;
}

export function generateResolverStreamToken(
  videoId: string,
  expires: number,
  secret: string
): string {
  return createHmac("sha256", secret)
    .update(`${videoId}:${expires}`)
    .digest("base64url");
}

export function buildResolverStreamUrl(
  resolverBase: string,
  videoId: string,
  options: { forceRefresh?: boolean; nowSeconds?: number } = {}
): string {
  const parts = [`id=${encodeURIComponent(videoId)}`];
  const secret = getStreamSigningSecret();
  if (secret) {
    const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    const expires = Math.floor(now) + getStreamTokenTtlSeconds();
    const sig = generateResolverStreamToken(videoId, expires, secret);
    parts.push(`exp=${expires}`, `sig=${encodeURIComponent(sig)}`);
  }
  if (options.forceRefresh) {
    parts.push("refresh=1");
  }
  return `${resolverBase}/stream?${parts.join("&")}`;
}

export async function resolveSignedStreamUrlFromResolver(
  resolverBase: string,
  videoId: string,
  forceRefresh = false,
  timeoutMs = 15000
): Promise<string | null> {
  try {
    const res = await fetch(
      `${resolverBase}/resolve?id=${encodeURIComponent(videoId)}${forceRefresh ? "&refresh=1" : ""}`,
      {
        headers: getResolverAuthHeaders(),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.url === "string" && data.url.length > 0 ? data.url : null;
  } catch {
    return null;
  }
}

function getRequestHost(req: NextRequest): string {
  const forwarded = req.headers?.get("x-forwarded-host");
  if (forwarded) {
    return forwarded.split(",")[0].trim().toLowerCase();
  }
  const host = req.headers?.get("host");
  if (host) {
    return host.split(",")[0].trim().toLowerCase();
  }
  return req.nextUrl?.host?.toLowerCase() || "";
}

function extractUrlHost(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).host.toLowerCase();
  } catch {
    return null;
  }
}

export function isCrossSiteMediaRequest(req: NextRequest): boolean {
  const secFetchSite = req.headers?.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return true;
  }

  const requestHost = getRequestHost(req);
  if (!requestHost) return false;

  const origin = req.headers?.get("origin");
  if (origin) {
    if (origin === "null") return true;
    const originHost = extractUrlHost(origin);
    if (!originHost || originHost !== requestHost) {
      return true;
    }
  }

  const referer = req.headers?.get("referer");
  if (referer) {
    const refererHost = extractUrlHost(referer);
    if (!refererHost || refererHost !== requestHost) {
      return true;
    }
  }

  return false;
}
