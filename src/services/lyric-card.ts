"use client";

export type LyricCardFormat = "story" | "square";
export type LyricCardTheme = "cover" | "charcoal" | "espresso";

export interface LyricCardOptions {
  title: string;
  artist: string;
  artworkUrl?: string;
  lines: string[];
  translations?: string[];
  includeTranslation?: boolean;
  format: LyricCardFormat;
  theme: LyricCardTheme;
  accentRgb: string;
  accentHex: string;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    const timer = setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const wrapped: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      wrapped.push(current);
      current = words[i];
    }
  }
  wrapped.push(current);
  return wrapped;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function sanitizeCardFilename(artist: string, title: string): string {
  const raw = `${artist}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `cloudio-lirik-${raw || "track"}.png`;
}

export async function renderLyricCardCanvas(
  options: LyricCardOptions
): Promise<HTMLCanvasElement> {
  const width = 1080;
  const height = options.format === "story" ? 1920 : 1080;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas tidak didukung di browser ini");
  }

  const fontStack = '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  const coverImg = options.artworkUrl ? await loadImageSafe(options.artworkUrl) : null;

  const isStory = options.format === "story";
  const accentRgb = options.accentRgb || "66, 180, 236";

  if (options.theme === "cover") {
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, `rgba(${accentRgb}, 0.55)`);
    bgGrad.addColorStop(0.5, "#15161a");
    bgGrad.addColorStop(1, "#0b0b0d");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (coverImg) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.filter = "blur(48px)";
      const scale = Math.max(width / coverImg.width, height / coverImg.height) * 1.15;
      const dw = coverImg.width * scale;
      const dh = coverImg.height * scale;
      ctx.drawImage(coverImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.restore();
    }

    const vignette = ctx.createRadialGradient(
      width * 0.3,
      height * 0.25,
      100,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.85
    );
    vignette.addColorStop(0, `rgba(${accentRgb}, 0.14)`);
    vignette.addColorStop(0.6, "rgba(11, 11, 13, 0.56)");
    vignette.addColorStop(1, "rgba(8, 8, 10, 0.86)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else if (options.theme === "espresso") {
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, "#241d17");
    bgGrad.addColorStop(0.52, "#151210");
    bgGrad.addColorStop(1, "#0d0b0a");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, "#1c1d21");
    bgGrad.addColorStop(0.5, "#121215");
    bgGrad.addColorStop(1, "#0a0a0c");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);
  }

  const cardPadX = 84;
  const cardW = width - cardPadX * 2;
  const innerPadX = 68;
  const innerPadY = 66;
  const textMaxW = cardW - innerPadX * 2;

  const cleanLines = options.lines
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 4);

  const showTrans =
    Boolean(options.includeTranslation) &&
    Array.isArray(options.translations) &&
    options.translations.some((t) => Boolean(t?.trim()));

  const totalChars = cleanLines.reduce((sum, l) => sum + l.length, 0);
  let lyricFontSize = isStory ? 54 : 46;
  if (cleanLines.length >= 4 || totalChars > 170) {
    lyricFontSize = isStory ? 44 : 36;
  } else if (cleanLines.length === 3 || totalChars > 110) {
    lyricFontSize = isStory ? 48 : 40;
  }
  if (showTrans) {
    lyricFontSize = Math.max(32, lyricFontSize - 6);
  }
  const lyricLineHeight = Math.round(lyricFontSize * 1.3);
  const transFontSize = Math.round(lyricFontSize * 0.56);
  const transLineHeight = Math.round(transFontSize * 1.38);
  const blockGap = Math.round(lyricFontSize * 0.52);

  const measuredBlocks: { lines: string[]; transLines: string[] }[] = [];
  let lyricsTotalHeight = 0;

  for (let i = 0; i < cleanLines.length; i++) {
    ctx.font = `700 ${lyricFontSize}px ${fontStack}`;
    const wrappedMain = wrapText(ctx, cleanLines[i], textMaxW);
    let wrappedTrans: string[] = [];
    if (showTrans && options.translations?.[i]?.trim()) {
      ctx.font = `500 ${transFontSize}px ${fontStack}`;
      wrappedTrans = wrapText(ctx, options.translations[i].trim(), textMaxW);
    }
    measuredBlocks.push({ lines: wrappedMain, transLines: wrappedTrans });
    lyricsTotalHeight += wrappedMain.length * lyricLineHeight;
    if (wrappedTrans.length > 0) {
      lyricsTotalHeight += 10 + wrappedTrans.length * transLineHeight;
    }
    if (i < cleanLines.length - 1) {
      lyricsTotalHeight += blockGap;
    }
  }

  const headerHeight = 128;
  const headerToBodyGap = 62;
  const bodyToFooterGap = 64;
  const footerHeight = 56;
  const contentHeight =
    innerPadY * 2 +
    headerHeight +
    headerToBodyGap +
    lyricsTotalHeight +
    bodyToFooterGap +
    footerHeight;

  const minCardH = isStory ? 840 : 720;
  const maxCardH = height - (isStory ? 260 : 120);
  const cardH = Math.max(minCardH, Math.min(maxCardH, contentHeight));
  const cardX = cardPadX;
  const cardY = Math.round((height - cardH) / 2);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.52)";
  ctx.shadowBlur = 72;
  ctx.shadowOffsetY = 28;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 44);
  if (options.theme === "cover") {
    const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    cardGrad.addColorStop(0, `rgba(${accentRgb}, 0.24)`);
    cardGrad.addColorStop(0.45, "rgba(20, 20, 23, 0.88)");
    cardGrad.addColorStop(1, "rgba(14, 14, 17, 0.94)");
    ctx.fillStyle = cardGrad;
  } else if (options.theme === "espresso") {
    ctx.fillStyle = "rgba(28, 23, 19, 0.94)";
  } else {
    ctx.fillStyle = "rgba(21, 21, 24, 0.94)";
  }
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 44);
  ctx.strokeStyle =
    options.theme === "espresso"
      ? "rgba(243, 201, 120, 0.16)"
      : "rgba(255, 255, 255, 0.11)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const headerX = cardX + innerPadX;
  const headerY = cardY + innerPadY;
  const coverSize = 112;

  ctx.save();
  drawRoundedRect(ctx, headerX, headerY, coverSize, coverSize, 22);
  ctx.clip();
  if (coverImg) {
    const s = Math.max(coverSize / coverImg.width, coverSize / coverImg.height);
    const dw = coverImg.width * s;
    const dh = coverImg.height * s;
    ctx.drawImage(
      coverImg,
      headerX + (coverSize - dw) / 2,
      headerY + (coverSize - dh) / 2,
      dw,
      dh
    );
  } else {
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(headerX, headerY, coverSize, coverSize);
    ctx.fillStyle = options.accentHex || "#42b4ec";
    ctx.font = `700 44px ${fontStack}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      (options.title || "C").slice(0, 1).toUpperCase(),
      headerX + coverSize / 2,
      headerY + coverSize / 2
    );
  }
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, headerX, headerY, coverSize, coverSize, 22);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  const metaX = headerX + coverSize + 28;
  const metaMaxW = cardX + cardW - innerPadX - metaX;

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#f5f3ef";
  ctx.font = `700 34px ${fontStack}`;
  ctx.fillText(truncateText(ctx, options.title || "Cloudio", metaMaxW), metaX, headerY + 18);

  ctx.fillStyle = options.theme === "espresso" ? "#d6b172" : "rgba(244, 242, 238, 0.64)";
  ctx.font = `500 26px ${fontStack}`;
  ctx.fillText(truncateText(ctx, options.artist || "", metaMaxW), metaX, headerY + 66);

  const bodyStartY = headerY + headerHeight + headerToBodyGap;
  const bodyMaxY = cardY + cardH - innerPadY - footerHeight - 24;
  let cursorY = bodyStartY;

  for (let i = 0; i < measuredBlocks.length; i++) {
    const block = measuredBlocks[i];
    ctx.fillStyle = "#f8f6f2";
    ctx.font = `800 ${lyricFontSize}px ${fontStack}`;
    for (const ln of block.lines) {
      if (cursorY + lyricLineHeight > bodyMaxY) break;
      ctx.fillText(ln, headerX, cursorY);
      cursorY += lyricLineHeight;
    }

    if (block.transLines.length > 0) {
      cursorY += 8;
      ctx.fillStyle = "#f3c978";
      ctx.font = `500 ${transFontSize}px ${fontStack}`;
      for (const tr of block.transLines) {
        if (cursorY + transLineHeight > bodyMaxY) break;
        ctx.fillText(tr, headerX, cursorY);
        cursorY += transLineHeight;
      }
    }

    cursorY += blockGap;
  }

  const footerY = cardY + cardH - innerPadY - footerHeight;
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(headerX, footerY);
  ctx.lineTo(cardX + cardW - innerPadX, footerY);
  ctx.stroke();
  ctx.restore();

  const brandDotColor =
    options.theme === "espresso"
      ? "#d6b172"
      : options.theme === "cover"
      ? options.accentHex || "#42b4ec"
      : "#42b4ec";

  const brandY = footerY + 34;
  ctx.save();
  ctx.fillStyle = brandDotColor;
  ctx.beginPath();
  ctx.arc(headerX + 10, brandY, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#f4f2ee";
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText("Cloudio", headerX + 30, brandY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(244, 242, 238, 0.42)";
  ctx.font = `500 22px ${fontStack}`;
  ctx.fillText("cloudio-music.vercel.app", cardX + cardW - innerPadX, brandY);
  ctx.restore();

  return canvas;
}

export async function renderLyricCardBlob(options: LyricCardOptions): Promise<Blob> {
  const canvas = await renderLyricCardCanvas(options);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat gambar kartu lirik"));
      },
      "image/png",
      1
    );
  });
}

export function downloadLyricCardBlob(blob: Blob, artist: string, title: string) {
  const filename = sanitizeCardFilename(artist, title);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function shareLyricCardBlob(
  blob: Blob,
  artist: string,
  title: string
): Promise<"shared" | "downloaded" | "cancelled"> {
  const filename = sanitizeCardFilename(artist, title);
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const file = new File([blob], filename, { type: "image/png" });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${title} - ${artist}`,
          text: `${title} — ${artist} di Cloudio`,
        });
        return "shared";
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  downloadLyricCardBlob(blob, artist, title);
  return "downloaded";
}
