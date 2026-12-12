import {Point, Stroke, TraceSymmetryMode, VectorizeOptions, VectorizeResult} from '../types/muggu';

function rdpSimplify(points: Point[], epsilon: number): Point[] {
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
      const projX = start.x + t * dx;
      const projY = start.y + t * dy;
      dist = Math.hypot(p.x - projX, p.y - projY);
    }
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, index + 1), epsilon);
    const right = rdpSimplify(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

/**
 * Centripetal Catmull-Rom spline fitting (alpha = 0.5 guarantees zero cusps or self-loops)
 * Produces smooth vector-grade curves matching hand-crafted presets.
 */
function fitCatmullRomSpline(points: Point[], samplesPerSeg = 6): Point[] {
  if (points.length <= 2) return points;
  const isClosed =
    points.length >= 4 &&
    Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 6;

  const pts = [...points];
  if (isClosed) {
    pts.pop();
    const n = pts.length;
    if (n < 3) return points;
    const out: Point[] = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      evalCatmullSegment(p0, p1, p2, p3, samplesPerSeg, out);
    }
    if (out.length > 0) out.push({...out[0]});
    return out;
  }

  // Open curve: extrapolate ghost endpoints cleanly
  const firstGhost: Point = {
    x: 2 * pts[0].x - pts[1].x,
    y: 2 * pts[0].y - pts[1].y,
  };
  const lastIdx = pts.length - 1;
  const lastGhost: Point = {
    x: 2 * pts[lastIdx].x - pts[lastIdx - 1].x,
    y: 2 * pts[lastIdx].y - pts[lastIdx - 1].y,
  };
  const extended = [firstGhost, ...pts, lastGhost];
  const out: Point[] = [];
  for (let i = 1; i < extended.length - 2; i++) {
    evalCatmullSegment(extended[i - 1], extended[i], extended[i + 1], extended[i + 2], samplesPerSeg, out);
  }
  out.push({...pts[lastIdx]});
  return out;
}

function evalCatmullSegment(
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
  samples: number,
  out: Point[]
) {
  const dist = (a: Point, b: Point) => Math.max(0.001, Math.hypot(b.x - a.x, b.y - a.y));
  const t0 = 0;
  const t1 = t0 + Math.sqrt(dist(p0, p1));
  const t2 = t1 + Math.sqrt(dist(p1, p2));
  const t3 = t2 + Math.sqrt(dist(p2, p3));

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

    const Cx = ((t2 - t) / (t2 - t1)) * B1x + ((t - t1) / (t2 - t1)) * B2x;
    const Cy = ((t2 - t) / (t2 - t1)) * B1y + ((t - t1) / (t2 - t1)) * B2y;
    out.push({x: Cx, y: Cy});
  }
}

function zhangSuenThinning(mask: Uint8Array, w: number, h: number): Uint8Array {
  const img = new Uint8Array(mask);
  let changed = true;
  let iter = 0;
  const maxIter = 45;
  const toZero: number[] = [];

  while (changed && iter < maxIter) {
    changed = false;
    iter++;

    for (let sub = 0; sub < 2; sub++) {
      toZero.length = 0;
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const idx = row + x;
          if (img[idx] === 0) continue;

          const p2 = img[idx - w];
          const p3 = img[idx - w + 1];
          const p4 = img[idx + 1];
          const p5 = img[idx + w + 1];
          const p6 = img[idx + w];
          const p7 = img[idx + w - 1];
          const p8 = img[idx - 1];
          const p9 = img[idx - w - 1];

          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;

          let A = 0;
          if (p2 === 0 && p3 === 1) A++;
          if (p3 === 0 && p4 === 1) A++;
          if (p4 === 0 && p5 === 1) A++;
          if (p5 === 0 && p6 === 1) A++;
          if (p6 === 0 && p7 === 1) A++;
          if (p7 === 0 && p8 === 1) A++;
          if (p8 === 0 && p9 === 1) A++;
          if (p9 === 0 && p2 === 1) A++;
          if (A !== 1) continue;

          if (sub === 0) {
            if (p2 * p4 * p6 !== 0) continue;
            if (p4 * p6 * p8 !== 0) continue;
          } else {
            if (p2 * p4 * p8 !== 0) continue;
            if (p2 * p6 * p8 !== 0) continue;
          }

          toZero.push(idx);
        }
      }

      if (toZero.length > 0) {
        changed = true;
        for (let i = 0; i < toZero.length; i++) {
          img[toZero[i]] = 0;
        }
      }
    }
  }

  return img;
}

const NEIGHBORS_8: ReadonlyArray<[number, number]> = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/**
 * Remove tiny dead-end spurs hanging off stroke junctions.
 */
function pruneSkeletonSpurs(skel: Uint8Array, w: number, h: number, maxSpurLen: number): Uint8Array {
  const out = new Uint8Array(skel);
  const countDeg = (idx: number) => {
    const x = idx % w;
    const y = Math.floor(idx / w);
    let deg = 0;
    for (const [dx, dy] of NEIGHBORS_8) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && out[ny * w + nx] === 1) {
        deg++;
      }
    }
    return deg;
  };

  for (let pass = 0; pass < 3; pass++) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const startIdx = y * w + x;
        if (out[startIdx] === 0 || countDeg(startIdx) !== 1) continue;

        const branch: number[] = [startIdx];
        let curr = startIdx;
        let prev = -1;
        let hitJunction = false;

        while (branch.length <= maxSpurLen) {
          const cx = curr % w;
          const cy = Math.floor(curr / w);
          let nextIdx = -1;
          for (const [dx, dy] of NEIGHBORS_8) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (nIdx !== prev && out[nIdx] === 1) {
              nextIdx = nIdx;
              break;
            }
          }
          if (nextIdx === -1) break;
          const deg = countDeg(nextIdx);
          if (deg >= 3) {
            hitJunction = true;
            break;
          }
          if (deg !== 2) {
            branch.push(nextIdx);
            break;
          }
          branch.push(nextIdx);
          prev = curr;
          curr = nextIdx;
        }

        if (hitJunction && branch.length <= maxSpurLen) {
          for (const bIdx of branch) {
            out[bIdx] = 0;
          }
        }
      }
    }
  }
  return out;
}

function extractPolylines(skel: Uint8Array, w: number, h: number): Point[][] {
  const degree = new Uint8Array(w * h);
  const activeIndices: number[] = [];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (skel[idx] === 0) continue;
      let deg = 0;
      for (const [dx, dy] of NEIGHBORS_8) {
        if (skel[(y + dy) * w + (x + dx)] === 1) deg++;
      }
      degree[idx] = deg;
      activeIndices.push(idx);
    }
  }

  const visitedEdges = new Set<string>();
  const visitedPixels = new Uint8Array(w * h);
  const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

  const getUnvisitedNeighbors = (idx: number): number[] => {
    const x = idx % w;
    const y = Math.floor(idx / w);
    const list: number[] = [];
    for (const [dx, dy] of NEIGHBORS_8) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nIdx = ny * w + nx;
      if (skel[nIdx] === 1 && !visitedEdges.has(edgeKey(idx, nIdx))) {
        list.push(nIdx);
      }
    }
    return list;
  };

  const traceFrom = (startIdx: number, firstNextIdx: number): Point[] => {
    const pts: Point[] = [{x: startIdx % w, y: Math.floor(startIdx / w)}];
    let currIdx = firstNextIdx;

    visitedEdges.add(edgeKey(startIdx, currIdx));
    visitedPixels[startIdx] = 1;

    while (true) {
      const cx = currIdx % w;
      const cy = Math.floor(currIdx / w);
      pts.push({x: cx, y: cy});
      visitedPixels[currIdx] = 1;

      const candidates = getUnvisitedNeighbors(currIdx);
      if (candidates.length === 0) break;

      // Multi-pixel tangent lookback (up to 6 points back) so crossings stay straight & smooth
      const backPt = pts[Math.max(0, pts.length - 6)];
      const inDx = cx - backPt.x;
      const inDy = cy - backPt.y;
      const inLen = Math.hypot(inDx, inDy) || 1;

      let bestNext = candidates[0];
      let bestScore = -2;
      for (const cand of candidates) {
        const nx = cand % w;
        const ny = Math.floor(cand / w);
        const ndx = nx - cx;
        const ndy = ny - cy;
        const nLen = Math.hypot(ndx, ndy) || 1;
        const dot = (inDx * ndx + inDy * ndy) / (inLen * nLen);
        if (dot > bestScore) {
          bestScore = dot;
          bestNext = cand;
        }
      }

      visitedEdges.add(edgeKey(currIdx, bestNext));
      currIdx = bestNext;

      if (currIdx === startIdx) {
        pts.push({x: startIdx % w, y: Math.floor(startIdx / w)});
        break;
      }
    }

    return pts;
  };

  const polylines: Point[][] = [];

  for (const idx of activeIndices) {
    if (degree[idx] === 1) {
      const nbs = getUnvisitedNeighbors(idx);
      for (const nb of nbs) {
        if (!visitedEdges.has(edgeKey(idx, nb))) {
          polylines.push(traceFrom(idx, nb));
        }
      }
    }
  }

  for (const idx of activeIndices) {
    if (degree[idx] >= 3) {
      let nbs = getUnvisitedNeighbors(idx);
      while (nbs.length > 0) {
        polylines.push(traceFrom(idx, nbs[0]));
        nbs = getUnvisitedNeighbors(idx);
      }
    }
  }

  for (const idx of activeIndices) {
    if (visitedPixels[idx] === 0) {
      const nbs = getUnvisitedNeighbors(idx);
      if (nbs.length > 0) {
        polylines.push(traceFrom(idx, nbs[0]));
      }
    }
  }

  return polylines;
}

/**
 * Merge polylines whose endpoints meet at a crossing/gap with smooth tangent alignment.
 * This turns broken X-crossings in Sikku Kolam into continuous flowing curves!
 */
function mergeSmoothJunctionPolylines(polylines: Point[][], maxGap = 6): Point[][] {
  const list = polylines.filter((p) => p.length >= 2).map((p) => [...p]);
  let mergedAny = true;

  const getStartTangent = (p: Point[]) => {
    const k = Math.min(p.length - 1, 5);
    const dx = p[k].x - p[0].x;
    const dy = p[k].y - p[0].y;
    const len = Math.hypot(dx, dy) || 1;
    return {x: dx / len, y: dy / len};
  };

  const getEndTangent = (p: Point[]) => {
    const k = Math.max(0, p.length - 1 - 5);
    const dx = p[p.length - 1].x - p[k].x;
    const dy = p[p.length - 1].y - p[k].y;
    const len = Math.hypot(dx, dy) || 1;
    return {x: dx / len, y: dy / len};
  };

  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < list.length && !mergedAny; i++) {
      for (let j = i + 1; j < list.length && !mergedAny; j++) {
        const a = list[i];
        const b = list[j];

        const aStart = a[0];
        const aEnd = a[a.length - 1];
        const bStart = b[0];
        const bEnd = b[b.length - 1];

        const tAStart = getStartTangent(a);
        const tAEnd = getEndTangent(a);
        const tBStart = getStartTangent(b);
        const tBEnd = getEndTangent(b);

        // Case 1: aEnd -> bStart
        if (Math.hypot(aEnd.x - bStart.x, aEnd.y - bStart.y) <= maxGap) {
          const dot = tAEnd.x * tBStart.x + tAEnd.y * tBStart.y;
          if (dot > 0.72) {
            list[i] = [...a, ...b.slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
        // Case 2: aEnd -> bEnd (reverse b)
        if (Math.hypot(aEnd.x - bEnd.x, aEnd.y - bEnd.y) <= maxGap) {
          const dot = tAEnd.x * -tBEnd.x + tAEnd.y * -tBEnd.y;
          if (dot > 0.72) {
            list[i] = [...a, ...[...b].reverse().slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
        // Case 3: bEnd -> aStart
        if (Math.hypot(bEnd.x - aStart.x, bEnd.y - aStart.y) <= maxGap) {
          const dot = tBEnd.x * tAStart.x + tBEnd.y * tAStart.y;
          if (dot > 0.72) {
            list[i] = [...b, ...a.slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
        // Case 4: aStart -> bStart (reverse a)
        if (Math.hypot(aStart.x - bStart.x, aStart.y - bStart.y) <= maxGap) {
          const dot = -tAStart.x * tBStart.x + -tAStart.y * tBStart.y;
          if (dot > 0.72) {
            list[i] = [...[...a].reverse(), ...b.slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
      }
    }
  }

  return list;
}

/**
 * Align detected chukkalu dots onto clean rows & columns (1D clustering along X and Y)
 * so hand-drawn irregular dot grids look crisp like Preset grids.
 */
function snapDotsToGrid(dots: Point[]): Point[] {
  if (dots.length < 4) return dots;

  const cluster1D = (vals: number[], tol: number): Map<number, number> => {
    const sorted = [...vals].sort((a, b) => a - b);
    const groups: number[][] = [];
    for (const v of sorted) {
      const g = groups[groups.length - 1];
      if (!g || Math.abs(v - g[g.length - 1]) > tol) {
        groups.push([v]);
      } else {
        g.push(v);
      }
    }
    const map = new Map<number, number>();
    for (const g of groups) {
      const mean = g.reduce((a, b) => a + b, 0) / g.length;
      for (const v of g) map.set(v, mean);
    }
    return map;
  };

  // Estimate tolerance ~32% of typical nearest-neighbor spacing
  let nnSum = 0;
  for (let i = 0; i < dots.length; i++) {
    let minD = Infinity;
    for (let j = 0; j < dots.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
      if (d < minD) minD = d;
    }
    if (Number.isFinite(minD)) nnSum += minD;
  }
  const avgSpacing = nnSum / dots.length;
  const tol = Math.min(0.085, Math.max(0.025, avgSpacing * 0.24));

  const xMap = cluster1D(
    dots.map((d) => d.x),
    tol
  );
  const yMap = cluster1D(
    dots.map((d) => d.y),
    tol
  );

  // Deduplicate if two dots snap onto exact same coordinate
  const snapped: Point[] = [];
  for (const d of dots) {
    const nx = xMap.get(d.x) ?? d.x;
    const ny = yMap.get(d.y) ?? d.y;
    if (!snapped.some((s) => Math.hypot(s.x - nx, s.y - ny) < tol * 0.5)) {
      snapped.push({x: nx, y: ny});
    }
  }
  return snapped;
}

function applySymmetryPerfection(
  dots: Point[],
  strokes: Stroke[],
  symmetry: TraceSymmetryMode
): {dots: Point[]; strokes: Stroke[]} {
  if (symmetry === 'none') return {dots, strokes};

  const dedupeDots = (pts: Point[]) => {
    const out: Point[] = [];
    for (const p of pts) {
      if (!out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.06)) {
        out.push(p);
      }
    }
    return out;
  };

  const strokeSignature = (s: Stroke) => {
    const mid = s[Math.floor(s.length / 2)];
    const a = s[0];
    const b = s[s.length - 1];
    return {a, mid, b};
  };

  const isDuplicateStroke = (cand: Stroke, existing: Stroke[]) => {
    const cs = strokeSignature(cand);
    for (const ex of existing) {
      const es = strokeSignature(ex);
      const sameMid = Math.hypot(cs.mid.x - es.mid.x, cs.mid.y - es.mid.y) < 0.08;
      const sameEnds =
        (Math.hypot(cs.a.x - es.a.x, cs.a.y - es.a.y) < 0.09 &&
          Math.hypot(cs.b.x - es.b.x, cs.b.y - es.b.y) < 0.09) ||
        (Math.hypot(cs.a.x - es.b.x, cs.a.y - es.b.y) < 0.09 &&
          Math.hypot(cs.b.x - es.a.x, cs.b.y - es.a.y) < 0.09);
      if (sameMid && sameEnds) return true;
    }
    return false;
  };

  if (symmetry === 'mirror-x') {
    const leftDots = dots.filter((d) => d.x <= 0.04);
    const rightDots = dots.filter((d) => d.x >= -0.04);
    const seedDots = leftDots.length >= rightDots.length ? leftDots : rightDots;
    const symDots = dedupeDots([
      ...seedDots,
      ...seedDots.map((d) => ({x: -d.x, y: d.y})),
    ]);

    const symStrokes: Stroke[] = [];
    for (const s of strokes) {
      const midX = s.reduce((acc, p) => acc + p.x, 0) / s.length;
      if (leftDots.length >= rightDots.length ? midX <= 0.05 : midX >= -0.05) {
        if (!isDuplicateStroke(s, symStrokes)) symStrokes.push(s);
        const mirrored = s.map((p) => ({x: -p.x, y: p.y}));
        if (!isDuplicateStroke(mirrored, symStrokes)) symStrokes.push(mirrored);
      }
    }
    return {dots: symDots, strokes: symStrokes};
  }

  // 4-Way Rotational Symmetry: pick top-left quadrant (or densest quadrant) & replicate 4x cleanly
  const rot = (p: Point, k: number): Point => {
    const ang = (k * Math.PI) / 2;
    const c = Math.round(Math.cos(ang));
    const s = Math.round(Math.sin(ang));
    return {x: p.x * c - p.y * s, y: p.x * s + p.y * c};
  };

  const quadDots = dots.filter((d) => d.x <= 0.05 && d.y <= 0.05);
  const seedDots = quadDots.length > 0 ? quadDots : dots;
  const symDots = dedupeDots(
    [0, 1, 2, 3].flatMap((k) => seedDots.map((d) => rot(d, k)))
  );

  // Pick strokes whose midpoint sits inside top-left or central zone
  const symStrokes: Stroke[] = [];
  for (const s of strokes) {
    const mid = s[Math.floor(s.length / 2)];
    if (mid.x <= 0.12 && mid.y <= 0.12) {
      for (let k = 0; k < 4; k++) {
        const rotated = s.map((p) => rot(p, k));
        if (!isDuplicateStroke(rotated, symStrokes)) {
          symStrokes.push(rotated);
        }
      }
    }
  }

  return {
    dots: symDots.length > 0 ? symDots : dots,
    strokes: symStrokes.length > 0 ? symStrokes : strokes,
  };
}

function orderDotsForDrawing(dots: Point[]): Point[] {
  if (dots.length <= 1) return dots;
  const sortedByY = [...dots].sort((a, b) => a.y - b.y);
  const rows: Point[][] = [];
  const rowThreshold = 0.06;

  for (const d of sortedByY) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(d.y - lastRow[0].y) > rowThreshold) {
      rows.push([d]);
    } else {
      lastRow.push(d);
    }
  }

  const ordered: Point[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    ordered.push(...row);
  }
  return ordered;
}

function orderStrokesNaturally(strokes: Stroke[], centerOut: boolean): Stroke[] {
  if (strokes.length <= 1) return strokes;
  const remaining = strokes.map((s) => [...s]);
  const ordered: Stroke[] = [];

  let bestStartIdx = 0;
  let bestScore = Infinity;
  for (let i = 0; i < remaining.length; i++) {
    const s = remaining[i];
    const mid = s[Math.floor(s.length / 2)];
    const score = centerOut
      ? Math.hypot(mid.x, mid.y) - Math.min(0.18, s.length * 0.002)
      : mid.y * 2 + mid.x;
    if (score < bestScore) {
      bestScore = score;
      bestStartIdx = i;
    }
  }

  const first = remaining.splice(bestStartIdx, 1)[0];
  ordered.push(first);
  let cursor = first[first.length - 1];

  while (remaining.length > 0) {
    let closestIdx = 0;
    let shouldReverse = false;
    let closestDist = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const s = remaining[i];
      const startDist = Math.hypot(s[0].x - cursor.x, s[0].y - cursor.y);
      const endDist = Math.hypot(s[s.length - 1].x - cursor.x, s[s.length - 1].y - cursor.y);

      if (startDist < closestDist) {
        closestDist = startDist;
        closestIdx = i;
        shouldReverse = false;
      }
      if (endDist < closestDist) {
        closestDist = endDist;
        closestIdx = i;
        shouldReverse = true;
      }
    }

    const nextStroke = remaining.splice(closestIdx, 1)[0];
    if (shouldReverse) nextStroke.reverse();
    ordered.push(nextStroke);
    cursor = nextStroke[nextStroke.length - 1];
  }

  return ordered;
}

export async function vectorizeMugguImage(
  imageSource: HTMLImageElement | string,
  options: VectorizeOptions
): Promise<VectorizeResult> {
  const img =
    typeof imageSource === 'string'
      ? await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Could not load uploaded image.'));
          el.src = imageSource;
        })
      : imageSource;

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  const cropX = Math.max(0, Math.min(0.95, options.crop.x)) * natW;
  const cropY = Math.max(0, Math.min(0.95, options.crop.y)) * natH;
  const cropW = Math.max(16, Math.min(natW - cropX, options.crop.w * natW));
  const cropH = Math.max(16, Math.min(natH - cropY, options.crop.h * natH));

  const maxDim = 560;
  const scale = Math.min(1, maxDim / Math.max(cropW, cropH));
  const w = Math.max(64, Math.round(cropW * scale));
  const h = Math.max(64, Math.round(cropH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const wctx = workCanvas.getContext('2d');
  if (!wctx) {
    throw new Error('2D Canvas context unavailable.');
  }

  wctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, w, h);
  const croppedDataUrl = workCanvas.toDataURL('image/png');

  const imageData = wctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  const lumHist = new Uint32Array(256);
  const rHist = new Uint32Array(256);
  const gHist = new Uint32Array(256);
  const bHist = new Uint32Array(256);

  const gray = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[p] = lum;
    lumHist[Math.min(255, Math.max(0, Math.round(lum)))]++;
    rHist[r]++;
    gHist[g]++;
    bHist[b]++;
  }

  const medianFromHist = (hist: Uint32Array, total: number) => {
    const half = total / 2;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= half) return v;
    }
    return 128;
  };

  const totalPixels = w * h;
  const medianLum = medianFromHist(lumHist, totalPixels);
  const bgR = medianFromHist(rHist, totalPixels);
  const bgG = medianFromHist(gHist, totalPixels);
  const bgB = medianFromHist(bHist, totalPixels);

  const detectedPolarity: 'dark-on-light' | 'light-on-dark' =
    options.polarity === 'auto'
      ? medianLum >= 120
        ? 'dark-on-light'
        : 'light-on-dark'
      : options.polarity;

  const signal = new Float32Array(totalPixels);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const colorDist = Math.hypot(r - bgR, g - bgG, b - bgB) * 0.58;
    if (detectedPolarity === 'dark-on-light') {
      const darkBoost = Math.max(0, 255 - gray[p]);
      signal[p] = Math.max(darkBoost, Math.min(255, colorDist * 1.15));
    } else {
      const lightBoost = Math.max(0, gray[p]);
      signal[p] = Math.max(lightBoost, Math.min(255, colorDist * 1.15));
    }
  }

  const blurred = new Float32Array(totalPixels);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let weight = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.min(w - 1, Math.max(0, x + dx));
          const k = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          sum += signal[ny * w + nx] * k;
          weight += k;
        }
      }
      blurred[y * w + x] = sum / weight;
    }
  }

  const integral = new Float64Array((w + 1) * (h + 1));
  const iw = w + 1;
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += blurred[(y - 1) * w + (x - 1)];
      integral[y * iw + x] = integral[(y - 1) * iw + x] + rowSum;
    }
  }

  const radius = Math.max(16, Math.round(Math.min(w, h) * 0.06));
  const localDelta = 40 - (options.sensitivity / 100) * 31;
  const globalBgSignal =
    detectedPolarity === 'dark-on-light' ? Math.max(0, 255 - medianLum) : Math.max(0, medianLum);
  const globalFloor = globalBgSignal + Math.max(10, localDelta * 0.72);

  const mask = new Uint8Array(totalPixels);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const count = (x1 - x0) * (y1 - y0);
      const sum =
        integral[y1 * iw + x1] -
        integral[y0 * iw + x1] -
        integral[y1 * iw + x0] +
        integral[y0 * iw + x0];
      const localMean = sum / count;
      const val = blurred[y * w + x];

      if (val > localMean + localDelta && val > globalFloor) {
        mask[y * w + x] = 1;
      }
    }
  }

  // Fill isolated 1px pinholes
  const closedMask = new Uint8Array(mask);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) {
        const n4 = mask[idx - 1] + mask[idx + 1] + mask[idx - w] + mask[idx + w];
        if (n4 >= 3) closedMask[idx] = 1;
      }
    }
  }

  // Connected-component analysis
  const visited = new Uint8Array(totalPixels);
  const lineMask = new Uint8Array(closedMask);
  const candidateDots: Array<{pt: Point; area: number}> = [];

  const minNoiseArea = Math.max(6, Math.round(6 + (options.cleanNoise / 100) * 72));
  const maxDotDim = Math.round(Math.min(w, h) * (0.028 + (options.dotRadiusBias / 100) * 0.055));
  const minDotArea = Math.max(12, minNoiseArea);
  const queue = new Int32Array(totalPixels);

  let lineBBoxMinX = Infinity;
  let lineBBoxMaxX = -Infinity;
  let lineBBoxMinY = Infinity;
  let lineBBoxMaxY = -Infinity;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (closedMask[start] === 0 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;
      let sumY = 0;

      while (head < tail) {
        const curr = queue[head++];
        const cx = curr % w;
        const cy = Math.floor(curr / w);
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        sumX += cx;
        sumY += cy;

        for (const [dx, dy] of NEIGHBORS_8) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (closedMask[nIdx] === 1 && visited[nIdx] === 0) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }

      const area = tail;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
      const fillRatio = area / (bw * bh);

      const isEdgeBar =
        options.ignoreEdgeBars &&
        ((bw > w * 0.68 && (minY <= 6 || maxY >= h - 7) && bh < h * 0.16) ||
          (bh > h * 0.68 && (minX <= 6 || maxX >= w - 7) && bw < w * 0.16));

      const isNoise = area < minNoiseArea || isEdgeBar;
      const isDot =
        options.detectDots &&
        !isNoise &&
        area >= minDotArea &&
        bw <= maxDotDim &&
        bh <= maxDotDim &&
        aspect <= 1.65 &&
        fillRatio >= 0.46;

      if (isNoise) {
        for (let k = 0; k < tail; k++) lineMask[queue[k]] = 0;
      } else if (isDot) {
        for (let k = 0; k < tail; k++) lineMask[queue[k]] = 0;
        candidateDots.push({pt: {x: sumX / area, y: sumY / area}, area});
      } else {
        // Real muggu line component -> expand line bounding box
        if (minX < lineBBoxMinX) lineBBoxMinX = minX;
        if (maxX > lineBBoxMaxX) lineBBoxMaxX = maxX;
        if (minY < lineBBoxMinY) lineBBoxMinY = minY;
        if (maxY > lineBBoxMaxY) lineBBoxMaxY = maxY;
      }
    }
  }

  // Filter candidate dots by median area AND spatial proximity to main muggu lines (if lines exist)
  let rawDots: Point[] = [];
  if (candidateDots.length >= 4) {
    const sortedAreas = candidateDots.map((d) => d.area).sort((a, b) => a - b);
    const medianArea = sortedAreas[Math.floor(sortedAreas.length / 2)];
    for (const cd of candidateDots) {
      if (cd.area >= medianArea * 0.35 && cd.area <= medianArea * 3.2) {
        rawDots.push(cd.pt);
      }
    }
  } else {
    rawDots = candidateDots.map((cd) => cd.pt);
  }

  if (Number.isFinite(lineBBoxMinX) && rawDots.length > 0) {
    const padX = Math.max(24, (lineBBoxMaxX - lineBBoxMinX) * 0.16);
    const padY = Math.max(24, (lineBBoxMaxY - lineBBoxMinY) * 0.16);
    rawDots = rawDots.filter(
      (d) =>
        d.x >= lineBBoxMinX - padX &&
        d.x <= lineBBoxMaxX + padX &&
        d.y >= lineBBoxMinY - padY &&
        d.y <= lineBBoxMaxY + padY
    );
  }

  // Diagnostic preview image
  const previewOut = wctx.createImageData(w, h);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    if (lineMask[i] === 1) {
      previewOut.data[p] = 255;
      previewOut.data[p + 1] = 255;
      previewOut.data[p + 2] = 255;
      previewOut.data[p + 3] = 255;
    } else {
      previewOut.data[p] = 74;
      previewOut.data[p + 1] = 15;
      previewOut.data[p + 2] = 8;
      previewOut.data[p + 3] = 255;
    }
  }
  wctx.putImageData(previewOut, 0, 0);
  for (const d of rawDots) {
    wctx.fillStyle = '#fbbf24';
    wctx.beginPath();
    wctx.arc(d.x, d.y, 4, 0, Math.PI * 2);
    wctx.fill();
  }
  const previewDataUrl = workCanvas.toDataURL('image/png');

  // 6. Zhang-Suen Thinning -> Spur Pruning -> Polyline Extraction -> Tangent-Merged Crossings -> Catmull-Rom Splines
  const rawSkel = zhangSuenThinning(lineMask, w, h);
  const prunedSkel = pruneSkeletonSpurs(rawSkel, w, h, 10);
  const rawPolylines = extractPolylines(prunedSkel, w, h);
  const mergedPolylines = mergeSmoothJunctionPolylines(rawPolylines, 7);

  const minStrokePts = Math.max(8, Math.round(8 + (options.cleanNoise / 100) * 20));
  const rdpEps = 1.4 + (options.smoothness / 100) * 3.6;
  const splineSamples = options.smoothness > 15 ? Math.round(4 + (options.smoothness / 100) * 5) : 1;

  const processedPolylines: Stroke[] = [];
  for (const poly of mergedPolylines) {
    if (poly.length < minStrokePts) continue;
    const simplified = rdpSimplify(poly, rdpEps);
    const splined = splineSamples > 1 ? fitCatmullRomSpline(simplified, splineSamples) : simplified;
    if (splined.length >= 2) {
      processedPolylines.push(splined);
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const d of rawDots) {
    if (d.x < minX) minX = d.x;
    if (d.x > maxX) maxX = d.x;
    if (d.y < minY) minY = d.y;
    if (d.y > maxY) maxY = d.y;
  }
  for (const s of processedPolylines) {
    for (const p of s) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) {
    return {
      dots: [],
      strokes: [],
      detectedPolarity,
      previewDataUrl,
      croppedDataUrl,
      stats: {dotCount: 0, strokeCount: 0, pointCount: 0},
    };
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(20, maxX - minX, maxY - minY);
  const normScale = 1.56 / span;

  let normDots = rawDots.map((d) => ({
    x: (d.x - cx) * normScale,
    y: (d.y - cy) * normScale,
  }));

  let normStrokes: Stroke[] = processedPolylines.map((s) =>
    s.map((p) => ({
      x: (p.x - cx) * normScale,
      y: (p.y - cy) * normScale,
    }))
  );

  if (options.snapDotsToGrid && normDots.length >= 4) {
    normDots = snapDotsToGrid(normDots);
  }

  if (options.symmetryMode !== 'none') {
    const sym = applySymmetryPerfection(normDots, normStrokes, options.symmetryMode);
    normDots = sym.dots;
    normStrokes = sym.strokes;
  }

  const orderedDots = orderDotsForDrawing(normDots);
  const orderedStrokes = orderStrokesNaturally(normStrokes, options.centerOutOrder);
  const pointCount = orderedStrokes.reduce((sum, s) => sum + s.length, 0);

  return {
    dots: orderedDots,
    strokes: orderedStrokes,
    detectedPolarity,
    previewDataUrl,
    croppedDataUrl,
    stats: {
      dotCount: orderedDots.length,
      strokeCount: orderedStrokes.length,
      pointCount,
    },
  };
}
