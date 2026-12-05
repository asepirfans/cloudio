import { NextRequest, NextResponse } from "next/server";
import { isAllowedStreamRedirectUrl, unmaskStreamUrl } from "@/audio/vault";
import {
  buildResolverStreamUrl,
  getResolverApiKey,
  getResolverBaseUrl,
  getStreamSigningSecret,
  isCrossSiteMediaRequest,
  resolveSignedStreamUrlFromResolver,
} from "@/audio/resolver-auth";
import { isTrustedAudiusOrigin } from "@/music/audius/client";

export const runtime = "nodejs";

const TRACK_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest) {
  if (isCrossSiteMediaRequest(req)) {
    return NextResponse.json(
      { error: "Cross-site requests are not allowed" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const searchParams = req.nextUrl.searchParams;
  const resolverBase = getResolverBaseUrl();
  const vault = searchParams.get("vault");

  if (vault) {
    const targetUrl = unmaskStreamUrl(vault);
    if (
      targetUrl &&
      (await isAllowedStreamRedirectUrl(targetUrl, resolverBase, isTrustedAudiusOrigin))
    ) {
      return NextResponse.redirect(targetUrl, {
        status: 307,
        headers: NO_STORE_HEADERS,
      });
    }
    return NextResponse.json(
      { error: "Invalid or disallowed stream target" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const id = searchParams.get("id");
  if (!id || !TRACK_ID_REGEX.test(id)) {
    return NextResponse.json(
      { error: "Missing or invalid stream parameters" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!resolverBase) {
    return NextResponse.json(
      { error: "Stream resolver is not configured" },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const forceRefresh = searchParams.get("refresh") === "1";
  let redirectUrl: string | null;
  if (getStreamSigningSecret()) {
    redirectUrl = buildResolverStreamUrl(resolverBase, id, { forceRefresh });
  } else if (getResolverApiKey()) {
    redirectUrl = await resolveSignedStreamUrlFromResolver(resolverBase, id, forceRefresh);
  } else {
    redirectUrl = buildResolverStreamUrl(resolverBase, id, { forceRefresh });
  }

  if (!redirectUrl) {
    return NextResponse.json(
      { error: "Stream unavailable" },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.redirect(redirectUrl, {
    status: 307,
    headers: NO_STORE_HEADERS,
  });
}
