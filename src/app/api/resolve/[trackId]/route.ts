import { NextRequest, NextResponse } from "next/server";
import { audiusProvider } from "@/music/audius/provider";
import { maskStreamUrl } from "@/audio/vault";
import {
  getResolverAuthHeaders,
  getResolverBaseUrl,
  isCrossSiteMediaRequest,
} from "@/audio/resolver-auth";

export const runtime = "nodejs";

const YTM_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const AUDIUS_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
) {
  return handleResolve(req, await params);
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
) {
  return handleResolve(req, await params);
}

async function handleResolve(
  req: NextRequest,
  { trackId }: { trackId: string }
) {
  if (isCrossSiteMediaRequest(req)) {
    return NextResponse.json(
      { status: "error", error: "Cross-site requests are not allowed" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!trackId) {
    return NextResponse.json({ error: "Missing trackId" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trackId);
  } catch {
    return NextResponse.json({ error: "Invalid trackId encoding" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parts = decoded.split(":");
  let provider = parts.length > 1 ? parts[0] : null;
  const providerTrackId = parts.length > 1 ? parts.slice(1).join(":") : decoded;

  const searchParams = req.nextUrl.searchParams;
  if (!provider) {
    provider = searchParams.get("provider") || "ytm";
  }

  if (provider !== "ytm" && provider !== "audius") {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const isValidTrackId =
    provider === "ytm"
      ? YTM_ID_REGEX.test(providerTrackId)
      : AUDIUS_ID_REGEX.test(providerTrackId);
  if (!isValidTrackId) {
    return NextResponse.json({ error: "Invalid trackId format" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const resolverBase = getResolverBaseUrl();

    if (provider === "ytm") {
      if (!resolverBase) {
        return NextResponse.json(
          { status: "error", message: "Stream resolver is not configured" },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }

      const res = await fetch(
        `${resolverBase}/resolve?id=${encodeURIComponent(providerTrackId)}${searchParams.get("refresh") === "1" ? "&refresh=1" : ""}`,
        {
          headers: getResolverAuthHeaders(),
          cache: "no-store",
          signal: AbortSignal.timeout(25000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.url !== "string" || !data.url) {
          return NextResponse.json(
            { status: "error", message: "Stream resolution failed" },
            { status: 502, headers: NO_STORE_HEADERS }
          );
        }
        const ticket = maskStreamUrl(data.url);
        return NextResponse.json(
          {
            status: "warmed",
            trackId: decoded,
            ticket,
            duration: data.duration,
            expiresAt: data.expiresAt,
          },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { status: "error", trackId: decoded },
        { status: res.status, headers: NO_STORE_HEADERS }
      );
    } else if (provider === "audius") {
      const source = await audiusProvider.getStream(providerTrackId);
      if (source?.url) {
        const ticket = maskStreamUrl(source.url);
        return NextResponse.json(
          {
            status: "warmed",
            trackId: decoded,
            ticket,
          },
          { headers: NO_STORE_HEADERS }
        );
      }
    }

    return NextResponse.json(
      { status: "unavailable", trackId: decoded },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[API /resolve]", err);
    return NextResponse.json(
      { status: "error", message: "Stream resolution failed" },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
