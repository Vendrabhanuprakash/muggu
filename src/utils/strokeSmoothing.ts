import {Point} from '../types/muggu';

function rdp(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    let dist: number;
    if (lenSq === 0) {
      dist = Math.hypot(p.x - start.x, p.y - start.y);
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / lenSq));
      dist = Math.hypot(p.x - (start.x + t * dx), p.y - (start.y + t * dy));
    }
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdp(points.slice(0, index + 1), epsilon);
    const right = rdp(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

function evalCatmull(
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
  samples: number,
  out: Point[]
) {
  const d = (a: Point, b: Point) => Math.max(0.0005, Math.hypot(b.x - a.x, b.y - a.y));
  const t0 = 0;
  const t1 = t0 + Math.sqrt(d(p0, p1));
  const t2 = t1 + Math.sqrt(d(p1, p2));
  const t3 = t2 + Math.sqrt(d(p2, p3));

  for (let s = 0; s < samples; s++) {
    const t = t1 + ((t2 - t1) * s) / samples;
    const A1x = ((t1 - t) / (t1 - t0)) * p0.x + ((t - t0) / (t1 - t0)) * p1.x;
    const A1y = ((t1 - t) / (t1 - t0)) * p0.y + ((t - t0) / (t1 - t0)) * p1.y;
    const A2x = ((t2 - t) / (t2 - t1)) * p1.x + ((t - t1) / (t2 - t1)) * p2.x;
    const A2y = ((t2 - t) / (t2 - t1)) * p1.y + ((t - t1) / (t2 - t1)) * p2.y;
    const A3x = ((t3 - t) / (t3 - t2)) * p2.x + ((t - t2) / (t3 - t2)) * p3.x;
    const A3y = ((t3 - t) / (t3 - t2)) * p2.y + ((t - t2) / (t3 - t2)) * p3.y;

    const B1x = ((t2 - t) / (t2 - t0)) * A1x + ((t - t0) / (t2 - t0)) * A2x;
    const B1y = ((t2 - t) / (t2 - t0)) * A1y + ((t - t0) / (t2 - t0)) * A2y;
    const B2x = ((t3 - t) / (t3 - t1)) * A2x + ((t - t1) / (t3 - t1)) * A3x;
    const B2y = ((t3 - t) / (t3 - t1)) * A2y + ((t - t1) / (t3 - t1)) * A3y;

    out.push({
      x: ((t2 - t) / (t2 - t1)) * B1x + ((t - t1) / (t2 - t1)) * B2x,
      y: ((t2 - t) / (t2 - t1)) * B1y + ((t - t1) / (t2 - t1)) * B2y,
    });
  }
}

/**
 * Smooths hand/finger-drawn curves on touch screens into clean spline strokes.
 */
export function smoothFingerStroke(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const simplified = rdp(points, 0.014);
  if (simplified.length <= 2) return simplified;

  const firstGhost: Point = {
    x: 2 * simplified[0].x - simplified[1].x,
    y: 2 * simplified[0].y - simplified[1].y,
  };
  const last = simplified.length - 1;
  const lastGhost: Point = {
    x: 2 * simplified[last].x - simplified[last - 1].x,
    y: 2 * simplified[last].y - simplified[last - 1].y,
  };
  const ext = [firstGhost, ...simplified, lastGhost];
  const out: Point[] = [];
  for (let i = 1; i < ext.length - 2; i++) {
    evalCatmull(ext[i - 1], ext[i], ext[i + 1], ext[i + 2], 5, out);
  }
  out.push({...simplified[last]});
  return out;
}
