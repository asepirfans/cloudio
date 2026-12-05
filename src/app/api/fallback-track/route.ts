import { NextRequest, NextResponse } from "next/server";
import { getYtClient } from "@/music/ytm/client";

const MAX_QUERY_CHARS = 200;

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json(
      { error: "Missing query" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (q.length > MAX_QUERY_CHARS) {
    return NextResponse.json(
      { error: `Query exceeds maximum length of ${MAX_QUERY_CHARS} characters` },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const yt = await getYtClient();
    const results = await yt.search(q);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const firstVideo = results.videos?.[0] as any;

    if (!firstVideo?.id) {
      return NextResponse.json(
        { error: "No video found" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        videoId: firstVideo.id,
        title: firstVideo.title?.toString(),
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      }
    );
  } catch (err) {
    console.error("[FallbackTrack] Error:", err);
    return NextResponse.json(
      { error: "Search failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
