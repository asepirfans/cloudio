import { NextRequest, NextResponse } from "next/server";
import { isAllowedStreamRedirectUrl, unmaskStreamUrl } from "@/audio/vault";
import { getResolverBaseUrl, isCrossSiteMediaRequest } from "@/audio/resolver-auth";
import { isTrustedAudiusOrigin } from "@/music/audius/client";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ ticket: string }> }
) {
  if (isCrossSiteMediaRequest(req)) {
    return NextResponse.json(
      { error: "Cross-site requests are not allowed" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const { ticket: rawTicket } = await params;
  const ticket = rawTicket.replace(/\.m4a$/, "");
  const targetUrl = unmaskStreamUrl(ticket);

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Invalid stream ticket" },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const resolverBase = getResolverBaseUrl();
  if (await isAllowedStreamRedirectUrl(targetUrl, resolverBase, isTrustedAudiusOrigin)) {
    return NextResponse.redirect(targetUrl, {
      status: 307,
      headers: NO_STORE_HEADERS,
    });
  }

  return NextResponse.json(
    { error: "Disallowed stream target" },
    { status: 403, headers: NO_STORE_HEADERS }
  );
}
