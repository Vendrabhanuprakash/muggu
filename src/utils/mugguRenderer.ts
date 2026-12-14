import {AspectRatio, FloorTheme, HandStyle, Point, Stroke} from '../types/muggu';
import {drawAnimatedHand} from './handRenderer';

export interface RenderConfig {
  floorTheme: FloorTheme;
  aspectRatio: AspectRatio;
  handStyle: HandStyle;
  handScale: number;
  channelName: string;
  showWatermark: boolean;
  showPencilBrand: boolean;
  strokeWidth: number;
  dotRadius: number;
  lightBackground?: boolean;
  customHandImage?: HTMLImageElement | null;
  referenceImage?: HTMLImageElement | null;
  referenceOpacity?: number;
  referenceOffset?: Point;
  referenceScale?: number;
}

export interface CustomFloorOptions {
  image?: HTMLImageElement | null;
  dimOpacity?: number;
  fit?: 'cover' | 'contain';
}

export interface TimelineSegment {
  kind: 'enter' | 'dot' | 'glide' | 'stroke' | 'exit' | 'hold';
  startT: number;
  endT: number;
  dotIndex?: number;
  strokeIndex?: number;
  from?: Point;
  to?: Point;
  strokeLength?: number;
}

export interface BuiltTimeline {
  segments: TimelineSegment[];
  totalDotCount: number;
}

export function getCanvasDimensions(aspect: AspectRatio): {width: number; height: number} {
  return aspect === '9:16' ? {width: 720, height: 1280} : {width: 1280, height: 720};
}

export function getStageTransform(width: number, height: number) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.42;
  return {cx, cy, radius};
}

export function normToCanvas(pt: Point, width: number, height: number): Point {
  const {cx, cy, radius} = getStageTransform(width, height);
  return {
    x: cx + pt.x * radius,
    y: cy + pt.y * radius,
  };
}

export function canvasToNorm(px: number, py: number, width: number, height: number): Point {
  const {cx, cy, radius} = getStageTransform(width, height);
  return {
    x: (px - cx) / radius,
    y: (py - cy) / radius,
  };
}

function strokeArcLength(stroke: Stroke): number {
  let len = 0;
  for (let i = 1; i < stroke.length; i++) {
    len += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
  }
  return Math.max(0.02, len);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function buildAnimationTimeline(
  dots: Point[],
  strokes: Stroke[],
  durationSec = 22
): BuiltTimeline {
  interface RawEvent {
    kind: TimelineSegment['kind'];
    weight: number;
    dotIndex?: number;
    strokeIndex?: number;
    from?: Point;
    to?: Point;
    strokeLength?: number;
  }

  const drawEvents: RawEvent[] = [];
  const offscreenStart: Point = {x: 1.55, y: 0.35};
  const offscreenEnd: Point = {x: 1.65, y: 0.45};

  const firstTarget: Point =
    dots.length > 0
      ? dots[0]
      : strokes.length > 0 && strokes[0].length > 0
      ? strokes[0][0]
      : {x: 0, y: 0};

  let cursor = firstTarget;

  // Phase 1: Dots (chukkalu)
  for (let i = 0; i < dots.length; i++) {
    const d = dots[i];
    const dist = Math.hypot(d.x - cursor.x, d.y - cursor.y);
    if (i > 0 && dist > 0.015) {
      drawEvents.push({
        kind: 'glide',
        weight: Math.min(0.18, Math.max(0.04, dist * 0.16)),
        from: cursor,
        to: d,
      });
    }
    drawEvents.push({
      kind: 'dot',
      weight: 0.08,
      dotIndex: i,
      to: d,
    });
    cursor = d;
  }

  // Phase 2: Continuous strokes with natural lift-and-glide transitions
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i];
    if (s.length < 2) continue;
    const startPt = s[0];
    const endPt = s[s.length - 1];
    const dist = Math.hypot(startPt.x - cursor.x, startPt.y - cursor.y);

    if (dist > 0.02) {
      drawEvents.push({
        kind: 'glide',
        weight: Math.min(0.28, Math.max(0.06, dist * 0.24)),
        from: cursor,
        to: startPt,
      });
    }

    const len = strokeArcLength(s);
    drawEvents.push({
      kind: 'stroke',
      weight: Math.max(0.15, len * 0.95),
      strokeIndex: i,
      strokeLength: len,
    });
    cursor = endPt;
  }

  const drawWeight = drawEvents.reduce((acc, e) => acc + e.weight, 0);
  const safeDur = Math.max(3, durationSec);
  const enterSec = Math.min(0.95, safeDur * 0.07);
  const exitSec = Math.min(1.0, safeDur * 0.08);
  const holdSec = Math.min(1.8, safeDur * 0.12);
  const drawSec = Math.max(0.5, safeDur - enterSec - exitSec - holdSec);

  const unitPerSec = drawWeight > 0 ? drawWeight / drawSec : 1;

  const events: RawEvent[] = [
    {
      kind: 'enter',
      weight: enterSec * unitPerSec,
      from: offscreenStart,
      to: firstTarget,
    },
    ...drawEvents,
    {
      kind: 'exit',
      weight: exitSec * unitPerSec,
      from: cursor,
      to: offscreenEnd,
    },
    {
      kind: 'hold',
      weight: holdSec * unitPerSec,
    },
  ];

  const totalWeight = events.reduce((acc, e) => acc + e.weight, 0) || 1;
  let acc = 0;
  const segments: TimelineSegment[] = events.map((e) => {
    const startT = acc / totalWeight;
    acc += e.weight;
    const endT = acc / totalWeight;
    return {
      kind: e.kind,
      startT,
      endT,
      dotIndex: e.dotIndex,
      strokeIndex: e.strokeIndex,
      from: e.from,
      to: e.to,
      strokeLength: e.strokeLength,
    };
  });

  return {
    segments,
    totalDotCount: dots.length,
  };
}

export function buildFloorBackground(
  width: number,
  height: number,
  theme: FloorTheme,
  customOptions?: CustomFloorOptions
): HTMLCanvasElement {
  const bg = document.createElement('canvas');
  bg.width = width;
  bg.height = height;
  const bctx = bg.getContext('2d');
  if (!bctx) return bg;

  if (theme === 'custom') {
    bctx.fillStyle = '#141210';
    bctx.fillRect(0, 0, width, height);

    const img = customOptions?.image;
    if (img) {
      const imgW = Math.max(1, img.naturalWidth || img.width);
      const imgH = Math.max(1, img.naturalHeight || img.height);
      const fit = customOptions?.fit ?? 'cover';

      if (fit === 'contain') {
        // Soft filled backdrop behind fitted photo so there are no harsh black bars
        const coverScale = Math.max(width / imgW, height / imgH);
        const cw = imgW * coverScale;
        const ch = imgH * coverScale;
        bctx.save();
        bctx.filter = 'blur(22px) brightness(0.55)';
        bctx.drawImage(img, (width - cw) / 2, (height - ch) / 2, cw, ch);
        bctx.restore();

        const containScale = Math.min(width / imgW, height / imgH);
        const dw = imgW * containScale;
        const dh = imgH * containScale;
        bctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
      } else {
        const coverScale = Math.max(width / imgW, height / imgH);
        const dw = imgW * coverScale;
        const dh = imgH * coverScale;
        bctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
      }
    }

    const dim = Math.max(0, Math.min(0.75, customOptions?.dimOpacity ?? 0.18));
    if (dim > 0) {
      bctx.fillStyle = `rgba(10, 8, 6, ${dim})`;
      bctx.fillRect(0, 0, width, height);
    }

    return bg;
  }

  if (theme === 'terracotta') {
    const rad = bctx.createRadialGradient(
      width * 0.48,
      height * 0.48,
      width * 0.08,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    rad.addColorStop(0, '#6a1207');
    rad.addColorStop(0.55, '#520c04');
    rad.addColorStop(1, '#310501');
    bctx.fillStyle = rad;
    bctx.fillRect(0, 0, width, height);

    // Organic clay / stucco mottled plaster texture (matches Sanghamithra Rangoli backdrop)
    for (let i = 0; i < 480; i++) {
      const x = Math.random() * width;
      const y = Math.random() * height;
      const rx = 18 + Math.random() * 55;
      const ry = 12 + Math.random() * 42;
      bctx.fillStyle =
        i % 2 === 0 ? 'rgba(130, 26, 10, 0.065)' : 'rgba(22, 3, 1, 0.075)';
      bctx.beginPath();
      bctx.ellipse(x, y, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2);
      bctx.fill();
    }

    for (let i = 0; i < 18000; i++) {
      const x = Math.random() * width;
      const y = Math.random() * height;
      bctx.fillStyle =
        i % 2 === 0 ? 'rgba(255, 190, 160, 0.025)' : 'rgba(15, 2, 0, 0.05)';
      bctx.fillRect(x, y, 1.5, 1.5);
    }
  } else if (theme === 'slate') {
    bctx.fillStyle = '#1d2024';
    bctx.fillRect(0, 0, width, height);

    bctx.strokeStyle = 'rgba(0,0,0,0.28)';
    bctx.lineWidth = 2;
    const step = 180;
    for (let x = step; x < width; x += step) {
      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, height);
      bctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(width, y);
      bctx.stroke();
    }

    for (let i = 0; i < 15000; i++) {
      const x = Math.random() * width;
      const y = Math.random() * height;
      bctx.fillStyle =
        i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
      bctx.fillRect(x, y, 1.5, 1.5);
    }
  } else if (theme === 'charcoal') {
    const rad = bctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      width * 0.05,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    rad.addColorStop(0, '#222426');
    rad.addColorStop(1, '#121315');
    bctx.fillStyle = rad;
    bctx.fillRect(0, 0, width, height);

    for (let i = 0; i < 14000; i++) {
      const x = Math.random() * width;
      const y = Math.random() * height;
      bctx.fillStyle =
        i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      bctx.fillRect(x, y, 1.5, 1.5);
    }
  } else {
    // Clean warm cream paper
    bctx.fillStyle = '#f6f1e7';
    bctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 12000; i++) {
      const x = Math.random() * width;
      const y = Math.random() * height;
      bctx.fillStyle =
        i % 2 === 0 ? 'rgba(120, 95, 60, 0.03)' : 'rgba(255, 255, 255, 0.04)';
      bctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  return bg;
}

function drawPartialStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  fraction: number, // 0..1 by arc length
  width: number,
  height: number,
  strokeWidth: number,
  isLightBg: boolean
): Point {
  if (stroke.length === 0) return {x: width / 2, y: height / 2};
  if (stroke.length === 1) return normToCanvas(stroke[0], width, height);

  const canvasPts = stroke.map((p) => normToCanvas(p, width, height));
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 1; i < canvasPts.length; i++) {
    const d = Math.hypot(canvasPts[i].x - canvasPts[i - 1].x, canvasPts[i].y - canvasPts[i - 1].y);
    segLens.push(d);
    totalLen += d;
  }

  const targetDist = Math.max(0, Math.min(1, fraction)) * totalLen;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(canvasPts[0].x, canvasPts[0].y);

  let accum = 0;
  let tip = canvasPts[0];

  for (let i = 0; i < segLens.length; i++) {
    const seg = segLens[i];
    if (accum + seg <= targetDist || fraction >= 0.9999) {
      ctx.lineTo(canvasPts[i + 1].x, canvasPts[i + 1].y);
      accum += seg;
      tip = canvasPts[i + 1];
    } else {
      const rem = targetDist - accum;
      const localT = seg > 0 ? rem / seg : 0;
      tip = {
        x: canvasPts[i].x + (canvasPts[i + 1].x - canvasPts[i].x) * localT,
        y: canvasPts[i].y + (canvasPts[i + 1].y - canvasPts[i].y) * localT,
      };
      ctx.lineTo(tip.x, tip.y);
      break;
    }
  }

  // Soft outer floor glow/shadow
  ctx.strokeStyle = isLightBg ? 'rgba(30, 20, 15, 0.14)' : 'rgba(255, 250, 240, 0.24)';
  ctx.lineWidth = strokeWidth + 3.6;
  ctx.stroke();

  // Crisp inner chalk/ink stroke
  ctx.strokeStyle = isLightBg ? '#1e1b18' : '#fcfaf5';
  ctx.lineWidth = strokeWidth;
  ctx.stroke();
  ctx.restore();

  return tip;
}

export function renderMugguFrame(
  ctx: CanvasRenderingContext2D,
  floorCanvas: HTMLCanvasElement,
  dots: Point[],
  strokes: Stroke[],
  timeline: BuiltTimeline,
  progress: number,
  config: RenderConfig
) {
  const width = floorCanvas.width;
  const height = floorCanvas.height;
  const isLightBg = config.lightBackground ?? config.floorTheme === 'paper';

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(floorCanvas, 0, 0);

  if (config.referenceImage && (config.referenceOpacity ?? 0) > 0) {
    const {cx, cy, radius} = getStageTransform(width, height);
    const imgW = config.referenceImage.naturalWidth || config.referenceImage.width;
    const imgH = config.referenceImage.naturalHeight || config.referenceImage.height;
    const refOffset = config.referenceOffset ?? {x: 0, y: 0};
    const refScale = config.referenceScale ?? 1;
    const maxSpan = radius * 1.65 * refScale;
    const s = maxSpan / Math.max(1, imgW, imgH);
    const drawCx = cx + refOffset.x * radius;
    const drawCy = cy + refOffset.y * radius;
    ctx.save();
    ctx.globalAlpha = config.referenceOpacity ?? 0.3;
    ctx.drawImage(
      config.referenceImage,
      drawCx - (imgW * s) / 2,
      drawCy - (imgH * s) / 2,
      imgW * s,
      imgH * s
    );
    ctx.restore();
  }

  // Determine how many dots and strokes are drawn at `progress`
  const clampedP = Math.max(0, Math.min(1, progress));
  let activeSeg: TimelineSegment | null = null;
  for (const seg of timeline.segments) {
    if (clampedP >= seg.startT && clampedP <= seg.endT) {
      activeSeg = seg;
      break;
    }
  }
  if (!activeSeg && timeline.segments.length > 0) {
    activeSeg = timeline.segments[timeline.segments.length - 1];
  }

  // Draw dots up to current timeline state
  const dotColor = isLightBg ? '#1e1b18' : '#ffffff';
  for (let i = 0; i < dots.length; i++) {
    const dotSeg = timeline.segments.find((s) => s.kind === 'dot' && s.dotIndex === i);
    if (!dotSeg || clampedP < dotSeg.startT) continue;

    const localT =
      clampedP >= dotSeg.endT
        ? 1
        : Math.max(0, Math.min(1, (clampedP - dotSeg.startT) / Math.max(0.0001, dotSeg.endT - dotSeg.startT)));
    const popScale = 0.35 + 0.65 * easeInOutCubic(localT);
    const cp = normToCanvas(dots[i], width, height);

    ctx.save();
    ctx.fillStyle = isLightBg ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, (config.dotRadius + 2) * popScale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, config.dotRadius * popScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Draw strokes up to current timeline state
  let activeStrokeTipCanvas: Point | null = null;
  for (let i = 0; i < strokes.length; i++) {
    const stSeg = timeline.segments.find((s) => s.kind === 'stroke' && s.strokeIndex === i);
    if (!stSeg || clampedP < stSeg.startT) continue;

    if (clampedP >= stSeg.endT) {
      drawPartialStroke(ctx, strokes[i], 1, width, height, config.strokeWidth, isLightBg);
    } else {
      const localT = (clampedP - stSeg.startT) / Math.max(0.0001, stSeg.endT - stSeg.startT);
      activeStrokeTipCanvas = drawPartialStroke(
        ctx,
        strokes[i],
        localT,
        width,
        height,
        config.strokeWidth,
        isLightBg
      );
    }
  }

  // Compute current hand tip position & lift height
  let handPosCanvas: Point | null = null;
  let liftAmount = 0;

  if (activeSeg) {
    const span = Math.max(0.0001, activeSeg.endT - activeSeg.startT);
    const localT = Math.max(0, Math.min(1, (clampedP - activeSeg.startT) / span));

    if (activeSeg.kind === 'enter' && activeSeg.from && activeSeg.to) {
      const eased = easeInOutCubic(localT);
      const normPt = {
        x: activeSeg.from.x + (activeSeg.to.x - activeSeg.from.x) * eased,
        y: activeSeg.from.y + (activeSeg.to.y - activeSeg.from.y) * eased,
      };
      handPosCanvas = normToCanvas(normPt, width, height);
      liftAmount = 1 - eased;
    } else if (activeSeg.kind === 'dot' && activeSeg.to) {
      handPosCanvas = normToCanvas(activeSeg.to, width, height);
      liftAmount = 0.05;
    } else if (activeSeg.kind === 'glide' && activeSeg.from && activeSeg.to) {
      const eased = easeInOutCubic(localT);
      const normPt = {
        x: activeSeg.from.x + (activeSeg.to.x - activeSeg.from.x) * eased,
        y: activeSeg.from.y + (activeSeg.to.y - activeSeg.from.y) * eased,
      };
      handPosCanvas = normToCanvas(normPt, width, height);
      liftAmount = Math.sin(localT * Math.PI);
    } else if (activeSeg.kind === 'stroke' && activeStrokeTipCanvas) {
      handPosCanvas = activeStrokeTipCanvas;
      liftAmount = 0;
    } else if (activeSeg.kind === 'exit' && activeSeg.from && activeSeg.to) {
      const eased = easeInOutCubic(localT);
      const normPt = {
        x: activeSeg.from.x + (activeSeg.to.x - activeSeg.from.x) * eased,
        y: activeSeg.from.y + (activeSeg.to.y - activeSeg.from.y) * eased,
      };
      handPosCanvas = normToCanvas(normPt, width, height);
      liftAmount = Math.min(1, eased * 1.4);
    }
  }

  // Channel Watermark (top-left golden script like Sanghamithra Rangoli)
  if (config.showWatermark && config.channelName.trim()) {
    ctx.save();
    const fontSize = Math.round(Math.min(width, height) * 0.044);
    ctx.font = `600 ${fontSize}px "Satisfy", Georgia, cursive`;
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetX = 1;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = isLightBg ? '#92400e' : '#f7d354';
    ctx.fillText(config.channelName.trim(), Math.round(width * 0.025), Math.round(height * 0.025));
    ctx.restore();
  }

  // Draw Hand on top of everything
  if (handPosCanvas) {
    const baseScale = (Math.min(width, height) / 720) * config.handScale;
    drawAnimatedHand(ctx, handPosCanvas.x, handPosCanvas.y, {
      style: config.handStyle,
      scale: baseScale,
      liftAmount,
      pencilLabel: config.showPencilBrand ? config.channelName : '',
      customHandImage: config.customHandImage,
    });
  }
}
