export interface StudioThumbnailOptions {
  mugguImage: HTMLImageElement | HTMLCanvasElement;
  headline: string;
  subtext: string;
  accentColor?: string;
  channelName?: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        // Append remaining words on final line if needed
        const rest = [current, ...words.slice(i + 1)].join(' ');
        current = rest;
        break;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

/**
 * Compose a crisp 1280x720 YouTube thumbnail directly from the user's finished Muggu
 * artwork + Gemini-generated headline, badge, and accent color.
 */
export async function composeStudioThumbnail(
  opts: StudioThumbnailOptions
): Promise<{dataUrl: string; blob: Blob}> {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize thumbnail canvas.');
  }

  const accent = /^#[0-9A-Fa-f]{6}$/.test(opts.accentColor ?? '')
    ? opts.accentColor!
    : '#F59E0B';

  const img = opts.mugguImage;
  const srcW =
    img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const srcH =
    img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;

  // Draw finished Muggu filling the frame cleanly
  ctx.fillStyle = '#180904';
  ctx.fillRect(0, 0, width, height);

  const scale = Math.max(width / Math.max(1, srcW), height / Math.max(1, srcH));
  const dw = srcW * scale;
  const dh = srcH * scale;
  // Shift slightly right so left-side bold title text never covers the Muggu center
  const dx = (width - dw) / 2 + (srcW < srcH ? 120 : 75);
  const dy = (height - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);

  // Soft left-side dark gradient scrim so thumbnail title pops cleanly on small phone screens
  const scrim = ctx.createLinearGradient(0, 0, width * 0.68, 0);
  scrim.addColorStop(0, 'rgba(12, 8, 6, 0.92)');
  scrim.addColorStop(0.55, 'rgba(12, 8, 6, 0.72)');
  scrim.addColorStop(1, 'rgba(12, 8, 6, 0.08)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);

  // Thin glowing framing accent bar along left edge
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 14, height);

  // Top subtext badge (e.g. "STEP BY STEP")
  const sub = opts.subtext.trim().toUpperCase();
  let textTopY = 170;
  if (sub) {
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    const padX = 20;
    const textW = ctx.measureText(sub).width;
    const boxW = Math.min(540, textW + padX * 2);
    const boxH = 48;

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(64, textTopY, boxW, boxH, 8);
    ctx.fill();

    ctx.fillStyle = '#140f0c';
    ctx.textBaseline = 'middle';
    ctx.fillText(sub, 64 + padX, textTopY + boxH / 2 + 1);
    textTopY += 76;
  }

  // Bold main headline
  const headline = (opts.headline.trim() || 'EASY FRIDAY MUGGU').toUpperCase();
  ctx.font = '800 76px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'top';
  const lines = wrapLines(ctx, headline, 560, 3);

  lines.forEach((line, idx) => {
    const y = textTopY + idx * 88;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFF9F0';
    ctx.fillText(line, 64, y);
    ctx.restore();
  });

  // Channel badge at bottom-left
  const chName = opts.channelName?.trim();
  if (chName) {
    ctx.save();
    ctx.font = '700 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = accent;
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 8;
    ctx.fillText(chName, 64, height - 86);
    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode thumbnail JPEG.'));
      },
      'image/jpeg',
      0.92
    );
  });

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return {dataUrl, blob};
}
