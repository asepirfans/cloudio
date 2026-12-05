import { NextRequest, NextResponse } from "next/server";
import { musicService } from "@/services/music-service";

const MAX_QUERY_CHARS = 200;

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get("q");
  if (!query || query.trim().length < 1) {
    return NextResponse.json(
      { tracks: [], artists: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const trimmed = query.trim();
  if (trimmed.length > MAX_QUERY_CHARS) {
    return NextResponse.json(
      { error: `Query exceeds maximum length of ${MAX_QUERY_CHARS} characters`, tracks: [], artists: [] },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const results = await musicService.search(trimmed);
    const hasResults =
      results.tracks.length > 0 ||
      results.artists.length > 0 ||
      (results.albums?.length ?? 0) > 0;

    return NextResponse.json(results, {
      headers: {
        "Cache-Control": hasResults
          ? "public, s-maxage=60, stale-while-revalidate=120"
          : "no-store",
      },
    });
  } catch (err) {
    console.error("[API /search]", err);
    return NextResponse.json(
      { error: "Search failed", tracks: [], artists: [] },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
