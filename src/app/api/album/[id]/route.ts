import { NextRequest, NextResponse } from "next/server";
import { musicService } from "@/services/music-service";

export const runtime = "nodejs";

const ALBUM_ID_REGEX = /^(?:ytm:)?[A-Za-z0-9_-]{1,128}$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  if (!id || id.length > 160) {
    return NextResponse.json(
      { error: "Missing or invalid album ID" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  let decodedId: string;
  try {
    decodedId = decodeURIComponent(id);
  } catch {
    return NextResponse.json(
      { error: "Invalid album ID encoding" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!ALBUM_ID_REGEX.test(decodedId)) {
    return NextResponse.json(
      { error: "Invalid album ID format" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const album = await musicService.getAlbum(decodedId);
    if (!album) {
      return NextResponse.json(
        { error: "Album not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { album },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      }
    );
  } catch (err) {
    console.error("[API /api/album/[id]]", err);
    return NextResponse.json(
      { error: "Failed to fetch album details" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
