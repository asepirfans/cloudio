import { NextRequest, NextResponse } from "next/server";
import { musicService } from "@/services/music-service";

export const runtime = "nodejs";

const ARTIST_ID_REGEX = /^(?:ytm:)?[A-Za-z0-9_-]{1,128}$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  if (!id || id.length > 160) {
    return NextResponse.json(
      { error: "Missing or invalid artist ID" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  let decodedId: string;
  try {
    decodedId = decodeURIComponent(id);
  } catch {
    return NextResponse.json(
      { error: "Invalid artist ID encoding" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!ARTIST_ID_REGEX.test(decodedId)) {
    return NextResponse.json(
      { error: "Invalid artist ID format" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const artist = await musicService.getArtist(decodedId);
    if (!artist) {
      return NextResponse.json(
        { error: "Artist not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { artist },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      }
    );
  } catch (err) {
    console.error("[API /api/artist/[id]]", err);
    return NextResponse.json(
      { error: "Failed to fetch artist details" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
