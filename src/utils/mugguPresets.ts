import {MugguDesign, Point, Stroke} from '../types/muggu';

function sampleCurve(fn: (t: number) => Point, steps = 40): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    pts.push(fn(i / steps));
  }
  return pts;
}

function cubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, steps = 28): Point[] {
  return sampleCurve((t) => {
    const omt = 1 - t;
    return {
      x: omt * omt * omt * p0.x + 3 * omt * omt * t * p1.x + 3 * omt * t * t * p2.x + t * t * t * p3.x,
      y: omt * omt * omt * p0.y + 3 * omt * omt * t * p1.y + 3 * omt * t * t * p2.y + t * t * t * p3.y,
    };
  }, steps);
}

export function rotatePoint(pt: Point, angle: number): Point {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: pt.x * c - pt.y * s,
    y: pt.x * s + pt.y * c,
  };
}

export function createDotGrid(n: number, span = 1.15): Point[] {
  if (n <= 0) return [];
  const pts: Point[] = [];
  const step = n > 1 ? span / (n - 1) : 0;
  const start = -span / 2;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      pts.push({x: start + c * step, y: start + r * step});
    }
  }
  return pts;
}

/**
 * Creates a traditional decreasing-ends diamond muggu dot grid (e.g., 4×1 => 1,2,3,4,3,2,1).
 * Middle row has `midCount` dots, decreasing by `step` (1 or 2) toward top and bottom ends.
 */
export function createDiamondDotGrid(midCount: number, endCount = 1, step = 1, span = 1.24): Point[] {
  if (midCount <= 0) return [];
  const counts: number[] = [];
  for (let c = endCount; c < midCount; c += step) {
    counts.push(c);
  }
  counts.push(midCount);
  for (let c = midCount - step; c >= endCount; c -= step) {
    counts.push(c);
  }

  const totalRows = counts.length;
  const maxCols = midCount;
  const dx = maxCols > 1 ? span / (maxCols - 1) : 0;
  const dy = totalRows > 1 ? span / (totalRows - 1) : 0;
  const startY = -((totalRows - 1) * dy) / 2;

  const pts: Point[] = [];
  for (let r = 0; r < totalRows; r++) {
    const count = counts[r];
    const y = startY + r * dy;
    const startX = -((count - 1) * dx) / 2;
    for (let c = 0; c < count; c++) {
      pts.push({x: startX + c * dx, y});
    }
  }
  return pts;
}

export const MUGGU_PRESETS: Record<string, MugguDesign> = {
  'sukravaram-diya': (() => {
    // 4x4 Chukkalu grid modeled after the reference Friday Rangoli tutorial
    const coords = [-0.54, -0.18, 0.18, 0.54];
    const dots: Point[] = [];
    for (const y of coords) {
      for (const x of coords) {
        dots.push({x, y});
      }
    }

    const strokes: Stroke[] = [];

    // 1. Center square connecting inner 4 dots
    strokes.push([
      {x: -0.18, y: -0.18},
      {x: 0.18, y: -0.18},
      {x: 0.18, y: 0.18},
      {x: -0.18, y: 0.18},
      {x: -0.18, y: -0.18},
    ]);

    // 2. Center double concentric circle (bindu)
    strokes.push(
      sampleCurve((t) => ({
        x: 0.095 * Math.cos(t * Math.PI * 2),
        y: 0.095 * Math.sin(t * Math.PI * 2),
      }), 36)
    );
    strokes.push(
      sampleCurve((t) => ({
        x: 0.042 * Math.cos(t * Math.PI * 2),
        y: 0.042 * Math.sin(t * Math.PI * 2),
      }), 24)
    );

    // 3. Cardinal lotus-diya petals (Left, Right, Top, Bottom)
    // Left petal: top arch from (-0.18,-0.12) curving over (-0.54,-0.18) to pointed flare
    const leftTop = [
      ...cubicBezier({x: -0.18, y: -0.09}, {x: -0.34, y: -0.30}, {x: -0.52, y: -0.22}, {x: -0.70, y: -0.24}, 24),
      ...cubicBezier({x: -0.70, y: -0.24}, {x: -0.60, y: -0.12}, {x: -0.60, y: -0.04}, {x: -0.54, y: 0.0}, 16),
    ];
    const leftBottom = [
      ...cubicBezier({x: -0.18, y: 0.09}, {x: -0.34, y: 0.30}, {x: -0.52, y: 0.22}, {x: -0.70, y: 0.24}, 24),
      ...cubicBezier({x: -0.70, y: 0.24}, {x: -0.60, y: 0.12}, {x: -0.60, y: 0.04}, {x: -0.54, y: 0.0}, 16),
    ];

    const cardinalAngles = [0, Math.PI, Math.PI / 2, -Math.PI / 2];
    for (const ang of cardinalAngles) {
      strokes.push(leftTop.map((p) => rotatePoint(p, ang)));
      strokes.push(leftBottom.map((p) => rotatePoint(p, ang)));
    }

    // 4. Four diagonal corner leaf petals around outer corner dots
    const cornerLeafA = cubicBezier(
      {x: -0.18, y: -0.18},
      {x: -0.44, y: -0.24},
      {x: -0.62, y: -0.46},
      {x: -0.68, y: -0.68},
      26
    );
    const cornerLeafB = cubicBezier(
      {x: -0.68, y: -0.68},
      {x: -0.46, y: -0.62},
      {x: -0.24, y: -0.44},
      {x: -0.18, y: -0.18},
      26
    );
    const diagLeaf = [...cornerLeafA, ...cornerLeafB.slice(1)];

    for (let k = 0; k < 4; k++) {
      const ang = (k * Math.PI) / 2;
      strokes.push(diagLeaf.map((p) => rotatePoint(p, ang)));
    }

    return {
      name: 'Sukravaram Diya & Lotus (4×4)',
      dots,
      strokes,
    };
  })(),

  'pournami-lotus': (() => {
    const dots = createDotGrid(5, 1.24);
    const strokes: Stroke[] = [];

    strokes.push(
      sampleCurve((t) => ({
        x: 0.14 * Math.cos(t * Math.PI * 2),
        y: 0.14 * Math.sin(t * Math.PI * 2),
      }), 44)
    );

    strokes.push(
      sampleCurve((t) => {
        const a = t * Math.PI * 2;
        const r = 0.24 + 0.055 * Math.cos(8 * a);
        return {x: r * Math.cos(a), y: r * Math.sin(a)};
      }, 88)
    );

    const petal = [
      ...cubicBezier({x: -0.20, y: -0.27}, {x: -0.26, y: -0.52}, {x: -0.09, y: -0.68}, {x: 0, y: -0.74}, 24),
      ...cubicBezier({x: 0, y: -0.74}, {x: 0.09, y: -0.68}, {x: 0.26, y: -0.52}, {x: 0.20, y: -0.27}, 24),
    ];

    const sideL = cubicBezier({x: -0.16, y: -0.34}, {x: -0.38, y: -0.38}, {x: -0.36, y: -0.56}, {x: -0.14, y: -0.60}, 22);
    const sideR = cubicBezier({x: 0.16, y: -0.34}, {x: 0.38, y: -0.38}, {x: 0.36, y: -0.56}, {x: 0.14, y: -0.60}, 22);

    for (let k = 0; k < 4; k++) {
      const ang = (k * Math.PI) / 2;
      strokes.push(petal.map((p) => rotatePoint(p, ang)));
      strokes.push(sideL.map((p) => rotatePoint(p, ang)));
      strokes.push(sideR.map((p) => rotatePoint(p, ang)));
    }

    const corner = sampleCurve((t) => {
      const a = t * Math.PI * 2;
      return {x: 0.48 + 0.11 * Math.cos(a), y: 0.48 + 0.11 * Math.sin(a)};
    }, 32);
    for (let k = 0; k < 4; k++) {
      strokes.push(corner.map((p) => rotatePoint(p, (k * Math.PI) / 2)));
    }

    return {
      name: 'Pournami Lotus (5×5)',
      dots,
      strokes,
    };
  })(),

  'ashtalakshmi-star': (() => {
    const dots = createDotGrid(7, 1.32);
    const strokes: Stroke[] = [];

    strokes.push(
      sampleCurve((t) => {
        const a = t * Math.PI * 4;
        const r = 0.14 * t;
        return {x: r * Math.cos(a), y: r * Math.sin(a)};
      }, 48)
    );

    const sq1: Stroke = [
      {x: -0.38, y: -0.38},
      {x: 0.38, y: -0.38},
      {x: 0.38, y: 0.38},
      {x: -0.38, y: 0.38},
      {x: -0.38, y: -0.38},
    ];
    strokes.push(sq1);
    strokes.push(sq1.map((p) => rotatePoint(p, Math.PI / 4)));

    strokes.push(
      sampleCurve((t) => {
        const a = t * Math.PI * 2;
        const r = 0.61 + 0.10 * Math.abs(Math.sin(6 * a));
        return {x: r * Math.cos(a), y: r * Math.sin(a)};
      }, 110)
    );

    return {
      name: 'Ashtalakshmi Star (7×7)',
      dots,
      strokes,
    };
  })(),

  'sikku-kolam': (() => {
    const dots = createDotGrid(5, 1.18);
    const strokes: Stroke[] = [];

    for (let k = 0; k < 2; k++) {
      const ang = (k * Math.PI) / 2;
      const wave = sampleCurve((t) => {
        const s = (t - 0.5) * 1.34;
        return {x: s, y: 0.24 * Math.sin(t * Math.PI * 4)};
      }, 72);
      strokes.push(wave.map((p) => rotatePoint(p, ang)));
    }

    strokes.push(
      sampleCurve((t) => {
        const a = t * Math.PI * 2;
        const r = 0.65 + 0.06 * Math.cos(4 * a);
        return {x: r * Math.cos(a), y: r * Math.sin(a)};
      }, 92)
    );

    return {
      name: 'Melikala Sikku Kolam (5×5)',
      dots,
      strokes,
    };
  })(),
};

/**
 * Generates a realistic simulated photo of a hand-drawn muggu on white notebook paper
 * so users can immediately test the Photo-to-Video pipeline with one click.
 */
export function createSamplePaperSketchDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 640;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  // Subtle uneven paper lighting gradient
  const paperGrad = ctx.createLinearGradient(0, 0, 640, 640);
  paperGrad.addColorStop(0, '#f4efe6');
  paperGrad.addColorStop(0.55, '#ebe4d8');
  paperGrad.addColorStop(1, '#d8cfc0');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, 640, 640);

  // Subtle paper grain
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.03)';
    ctx.fillRect(Math.random() * 640, Math.random() * 640, 1.5, 1.5);
  }

  const preset = MUGGU_PRESETS['sukravaram-diya'];
  const cx = 320;
  const cy = 320;
  const rad = 215;

  // Draw black gel-pen dots
  ctx.fillStyle = '#1b1918';
  for (const d of preset.dots) {
    ctx.beginPath();
    ctx.arc(cx + d.x * rad, cy + d.y * rad, 6.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw black pen strokes
  ctx.strokeStyle = '#1f1c1a';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of preset.strokes) {
    if (s.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(cx + s[0].x * rad, cy + s[0].y * rad);
    for (let i = 1; i < s.length; i++) {
      ctx.lineTo(cx + s[i].x * rad, cy + s[i].y * rad);
    }
    ctx.stroke();
  }

  return c.toDataURL('image/png');
}
