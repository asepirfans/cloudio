export type SocialPlatform = "tiktok" | "instagram" | "youtube";

const TIKTOK_URL_RE = /https?:\/\/(?:(?:www|vt|vm|m|lite|t)\.)?tiktok\.com\/\S+/i;
const INSTAGRAM_URL_RE = /https?:\/\/(?:(?:www|m)\.)?instagram\.com\/(?:reel|reels|p|share)\/\S+/i;
const YOUTUBE_URL_RE = /https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)\S+/i;

const MAX_INPUT_CHARS = 1000;
const MAX_URL_CHARS = 500;

export interface ExtractedSocialUrl {
  url: string;
  platform: SocialPlatform;
}

export function extractRecognizableSocialUrl(rawInput: string): ExtractedSocialUrl | null {
  if (!rawInput || rawInput.length > MAX_INPUT_CHARS) return null;

  const patterns: { re: RegExp; platform: SocialPlatform }[] = [
    { re: TIKTOK_URL_RE, platform: "tiktok" },
    { re: INSTAGRAM_URL_RE, platform: "instagram" },
    { re: YOUTUBE_URL_RE, platform: "youtube" },
  ];

  for (const { re, platform } of patterns) {
    const match = re.exec(rawInput);
    if (match) {
      const cleaned = match[0].replace(/[.,;!?)'"]+$/, "").trim();
      if (cleaned.length <= MAX_URL_CHARS) {
        return { url: cleaned, platform };
      }
    }
  }

  return null;
}

export function getSocialPlatformLabel(platform: SocialPlatform | string): string {
  switch (platform) {
    case "tiktok":
      return "TikTok";
    case "instagram":
      return "Instagram";
    case "youtube":
      return "YouTube";
    default:
      return "Link Media";
  }
}
