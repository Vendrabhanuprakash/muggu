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
 * Centripetal Catmull-Rom spline fitting (alpha = 0.5 guarantees zero cusps or self-loops).
 */
function fitCatmullRomSpline(points: Point[], samplesPerSeg = 6, closeDist = 0.04): Point[] {
  if (points.length <= 2) return points;
  const isClosed =
    points.length >= 4 &&
    Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) <
      closeDist;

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
  const dist = (a: Point, b: Point) => Math.max(0.0005, Math.hypot(b.x - a.x, b.y - a.y));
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
 * Bridge 1px gaps along strokes and fill tiny interior pinholes inside thick lines
 * so Zhang-Suen thinning produces a single centerline without parallel double walls.
 */
function sealLineMaskForSingleSkeleton(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(mask);

  // 1. Bridge 1px opposite-neighbor skips
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (mask[idx] === 1) continue;
      if (
        (mask[idx - 1] === 1 && mask[idx + 1] === 1) ||
        (mask[idx - w] === 1 && mask[idx + w] === 1) ||
        (mask[idx - w - 1] === 1 && mask[idx + w + 1] === 1) ||
        (mask[idx - w + 1] === 1 && mask[idx + w - 1] === 1)
      ) {
        out[idx] = 1;
      }
    }
  }

  // 2. Fill tiny interior holes (area <= 20px) inside thick ink/chalk lines
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const start = y * w + x;
      if (out[start] === 1 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      let touchesBorder = false;
      queue[tail++] = start;
      visited[start] = 1;

      while (head < tail) {
        const curr = queue[head++];
        const cx = curr % w;
        const cy = Math.floor(curr / w);
        if (cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1) {
          touchesBorder = true;
        }
        for (const [dx, dy] of [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ] as const) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (out[nIdx] === 0 && visited[nIdx] === 0) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }

      if (!touchesBorder && tail <= 36) {
        for (let k = 0; k < tail; k++) {
          out[queue[k]] = 1;
        }
      }
    }
  }

  return out;
}

function zhangSuenThinning(mask: Uint8Array, w: number, h: number): Uint8Array {
  const img = new Uint8Array(mask);
  let changed = true;
  let iter = 0;
  const maxIter = 48;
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

/**
 * Remove redundant 4-connected diagonal staircase elbow pixels (where all active 3x3
 * neighbors already form a single 8-connected component) so curves stay 1px thin
 * with degree 2 and only genuine crossings/branches have degree >= 3.
 */
function removeRedundantCorners(skel: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(skel);
  let changed = true;

  while (changed) {
    changed = false;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (out[idx] === 0) continue;

        const pts: Array<[number, number]> = [];
        for (const [dx, dy] of NEIGHBORS_8) {
          if (out[(y + dy) * w + (x + dx)] === 1) {
            pts.push([dx, dy]);
          }
        }
        if (pts.length < 2) continue;

        const seen = new Uint8Array(pts.length);
        const queue = [0];
        seen[0] = 1;
        let head = 0;

        while (head < queue.length) {
          const cur = pts[queue[head++]];
          for (let j = 0; j < pts.length; j++) {
            if (seen[j]) continue;
            if (Math.abs(cur[0] - pts[j][0]) <= 1 && Math.abs(cur[1] - pts[j][1]) <= 1) {
              seen[j] = 1;
              queue.push(j);
            }
          }
        }

        if (queue.length === pts.length) {
          out[idx] = 0;
          changed = true;
        }
      }
    }
  }

  return out;
}

/**
 * Trace skeleton into maximal continuous polylines by building a crossing graph,
 * contracting short Zhang-Suen bridge artifacts at X-intersections, and pairing
 * smooth opposite branches straight through every crossing.
 */
function extractPolylines(skel: Uint8Array, w: number, h: number): Point[][] {
  const total = w * h;
  const degree = new Uint8Array(total);
  const activeIndices: number[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (skel[idx] === 0) continue;
      let deg = 0;
      for (const [dx, dy] of NEIGHBORS_8) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && skel[ny * w + nx] === 1) {
          deg++;
        }
      }
      degree[idx] = deg;
      activeIndices.push(idx);
    }
  }

  const getNeighbors = (idx: number): number[] => {
    const x = idx % w;
    const y = Math.floor(idx / w);
    const out: number[] = [];
    for (const [dx, dy] of NEIGHBORS_8) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
        const nIdx = ny * w + nx;
        if (skel[nIdx] === 1) out.push(nIdx);
      }
    }
    return out;
  };

  interface RawArc {
    uIdx: number;
    vIdx: number;
    pts: Point[];
  }

  const rawArcs: RawArc[] = [];
  const visitedEdges = new Set<string>();
  const visitedDeg2 = new Uint8Array(total);
  const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

  const isKey = (idx: number) => degree[idx] === 1 || degree[idx] >= 3;

  // 1. Extract all elementary pixel chains connecting key vertices (degree 1 or >= 3)
  for (const startIdx of activeIndices) {
    if (!isKey(startIdx)) continue;
    for (const nb of getNeighbors(startIdx)) {
      const ek = edgeKey(startIdx, nb);
      if (visitedEdges.has(ek)) continue;

      const pts: Point[] = [{x: startIdx % w, y: Math.floor(startIdx / w)}];
      visitedEdges.add(ek);

      let prev = startIdx;
      let curr = nb;

      while (true) {
        pts.push({x: curr % w, y: Math.floor(curr / w)});
        if (isKey(curr)) break;
        visitedDeg2[curr] = 1;

        const nexts = getNeighbors(curr).filter(
          (n) => n !== prev && !visitedEdges.has(edgeKey(curr, n))
        );
        if (nexts.length === 0) break;

        const next = nexts[0];
        visitedEdges.add(edgeKey(curr, next));
        prev = curr;
        curr = next;
      }

      rawArcs.push({uIdx: startIdx, vIdx: curr, pts});
    }
  }

  // 2. Contract crossing clusters (adjacent degree >= 3 vertices joined by short thinning bridges)
  const parent = new Map<number, number>();
  for (const idx of activeIndices) {
    if (isKey(idx)) parent.set(idx, idx);
  }
  const findRoot = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const p = parent.get(c)!;
      parent.set(c, r);
      c = p;
    }
    return r;
  };
  const unionNodes = (a: number, b: number) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const arc of rawArcs) {
    if (degree[arc.uIdx] >= 3 && degree[arc.vIdx] >= 3) {
      const p0 = arc.pts[0];
      const p1 = arc.pts[arc.pts.length - 1];
      if (arc.pts.length <= 7 && Math.hypot(p1.x - p0.x, p1.y - p0.y) <= 6.5) {
        unionNodes(arc.uIdx, arc.vIdx);
      }
    }
  }

  const clusterMembers = new Map<number, number[]>();
  for (const idx of parent.keys()) {
    const r = findRoot(idx);
    const arr = clusterMembers.get(r);
    if (arr) arr.push(idx);
    else clusterMembers.set(r, [idx]);
  }

  const clusterCenter = new Map<number, Point>();
  for (const [root, members] of clusterMembers.entries()) {
    let sx = 0;
    let sy = 0;
    for (const m of members) {
      sx += m % w;
      sy += Math.floor(m / w);
    }
    clusterCenter.set(root, {x: sx / members.length, y: sy / members.length});
  }

  interface GraphArc {
    id: number;
    u: number;
    v: number;
    pts: Point[];
  }

  const arcLenPx = (pts: Point[]) => {
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    return len;
  };

  const graphArcs: GraphArc[] = [];
  for (const raw of rawArcs) {
    const u = findRoot(raw.uIdx);
    const v = findRoot(raw.vIdx);
    const len = arcLenPx(raw.pts);

    // Discard internal bridges or tiny pinhole loops inside a contracted crossing
    if (u === v && len <= 18) continue;

    // Discard tiny dead-end spurs that slipped into the graph
    const uIsLeaf = (clusterMembers.get(u)?.length ?? 0) === 1 && degree[u] === 1;
    const vIsLeaf = (clusterMembers.get(v)?.length ?? 0) === 1 && degree[v] === 1;
    if ((uIsLeaf || vIsLeaf) && len <= 8 && u !== v) continue;

    const uCenter = clusterCenter.get(u)!;
    const vCenter = clusterCenter.get(v)!;
    const uMulti = (clusterMembers.get(u)?.length ?? 1) > 1;
    const vMulti = (clusterMembers.get(v)?.length ?? 1) > 1;

    let body = raw.pts.slice(1, -1);
    if (uMulti && body.length > 3) {
      let cut = 0;
      while (
        cut < body.length - 3 &&
        Math.hypot(body[cut].x - uCenter.x, body[cut].y - uCenter.y) < 2.2
      ) {
        cut++;
      }
      body = body.slice(cut);
    }
    if (vMulti && body.length > 3) {
      let cut = body.length - 1;
      while (
        cut > 2 &&
        Math.hypot(body[cut].x - vCenter.x, body[cut].y - vCenter.y) < 2.2
      ) {
        cut--;
      }
      body = body.slice(0, cut + 1);
    }

    const pts = [uCenter, ...body, vCenter];
    if (pts.length >= 2) {
      graphArcs.push({id: graphArcs.length, u, v, pts});
    }
  }

  // 3. Measure outward tangents at every node and pair smooth opposite branches
  type Side = 'start' | 'end';
  interface ArcEndRef {
    arcId: number;
    side: Side;
    key: string;
    outDir: Point;
  }

  const computeOutwardDir = (pts: Point[], fromStart: boolean): Point => {
    const ordered = fromStart ? pts : [...pts].reverse();
    let pNear = ordered[0];
    let pFar = ordered[ordered.length - 1];
    let acc = 0;
    let foundNear = false;

    for (let i = 1; i < ordered.length; i++) {
      acc += Math.hypot(ordered[i].x - ordered[i - 1].x, ordered[i].y - ordered[i - 1].y);
      if (!foundNear && acc >= 3 && ordered.length > 5) {
        pNear = ordered[i];
        foundNear = true;
      }
      if (acc >= 15) {
        pFar = ordered[i];
        break;
      }
    }

    if (Math.hypot(pFar.x - pNear.x, pFar.y - pNear.y) < 1.5) {
      pNear = ordered[0];
      pFar = ordered[ordered.length - 1];
    }

    const dx = pFar.x - pNear.x;
    const dy = pFar.y - pNear.y;
    const len = Math.hypot(dx, dy) || 1;
    return {x: dx / len, y: dy / len};
  };

  const nodeIncidence = new Map<number, ArcEndRef[]>();
  const addInc = (node: number, ref: ArcEndRef) => {
    const arr = nodeIncidence.get(node);
    if (arr) arr.push(ref);
    else nodeIncidence.set(node, [ref]);
  };

  for (const arc of graphArcs) {
    addInc(arc.u, {
      arcId: arc.id,
      side: 'start',
      key: `${arc.id}:start`,
      outDir: computeOutwardDir(arc.pts, true),
    });
    addInc(arc.v, {
      arcId: arc.id,
      side: 'end',
      key: `${arc.id}:end`,
      outDir: computeOutwardDir(arc.pts, false),
    });
  }

  const partner = new Map<string, {arcId: number; side: Side; key: string}>();
  for (const ends of nodeIncidence.values()) {
    if (ends.length < 2) continue;

    if (ends.length === 2) {
      const a = ends[0];
      const b = ends[1];
      if (a.arcId === b.arcId) continue;
      const align = -(a.outDir.x * b.outDir.x + a.outDir.y * b.outDir.y);
      if (align > -0.35) {
        partner.set(a.key, {arcId: b.arcId, side: b.side, key: b.key});
        partner.set(b.key, {arcId: a.arcId, side: a.side, key: a.key});
      }
      continue;
    }

    const pairs: Array<{i: number; j: number; align: number}> = [];
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        if (ends[i].arcId === ends[j].arcId) continue;
        const align = -(
          ends[i].outDir.x * ends[j].outDir.x + ends[i].outDir.y * ends[j].outDir.y
        );
        if (align > 0.35) {
          pairs.push({i, j, align});
        }
      }
    }
    pairs.sort((a, b) => b.align - a.align);

    const pairedEnds = new Set<number>();
    for (const pair of pairs) {
      if (pairedEnds.has(pair.i) || pairedEnds.has(pair.j)) continue;
      pairedEnds.add(pair.i);
      pairedEnds.add(pair.j);
      const a = ends[pair.i];
      const b = ends[pair.j];
      partner.set(a.key, {arcId: b.arcId, side: b.side, key: b.key});
      partner.set(b.key, {arcId: a.arcId, side: a.side, key: a.key});
    }
  }

  // 4. Walk paired arcs into minimal continuous strokes (open paths first, then closed cycles)
  const polylines: Point[][] = [];
  const visitedArcs = new Uint8Array(graphArcs.length);

  const walkChain = (startArcId: number, enterSide: Side): Point[] => {
    const out: Point[] = [];
    let arcId = startArcId;
    let side = enterSide;

    while (true) {
      visitedArcs[arcId] = 1;
      const arc = graphArcs[arcId];
      const seg = side === 'start' ? arc.pts : [...arc.pts].reverse();
      if (out.length === 0) {
        for (const p of seg) out.push({...p});
      } else {
        for (let i = 1; i < seg.length; i++) out.push({...seg[i]});
      }

      const exitSide: Side = side === 'start' ? 'end' : 'start';
      const next = partner.get(`${arcId}:${exitSide}`);
      if (!next) break;
      if (visitedArcs[next.arcId] === 1) {
        // Close seamlessly if returning to the start of this cycle
        if (next.arcId === startArcId && next.side === enterSide && out.length >= 4) {
          const last = out[out.length - 1];
          const first = out[0];
          if (Math.hypot(last.x - first.x, last.y - first.y) > 0.5) {
            out.push({...first});
          }
        }
        break;
      }

      arcId = next.arcId;
      side = next.side;
    }

    return out;
  };

  // Pass A: Open chains starting at unpaired endpoints or T-junction stems
  for (const arc of graphArcs) {
    if (visitedArcs[arc.id] === 1) continue;
    if (!partner.has(`${arc.id}:start`)) {
      polylines.push(walkChain(arc.id, 'start'));
    } else if (!partner.has(`${arc.id}:end`)) {
      polylines.push(walkChain(arc.id, 'end'));
    }
  }

  // Pass B: Closed Eulerian loops
  for (const arc of graphArcs) {
    if (visitedArcs[arc.id] === 1) continue;
    polylines.push(walkChain(arc.id, 'start'));
  }

  // Pass C: Isolated pure loops with zero degree !== 2 pixels
  for (const startIdx of activeIndices) {
    if (degree[startIdx] !== 2 || visitedDeg2[startIdx] === 1) continue;
    const nbs = getNeighbors(startIdx);
    if (nbs.length === 0) continue;

    const pts: Point[] = [{x: startIdx % w, y: Math.floor(startIdx / w)}];
    visitedDeg2[startIdx] = 1;
    let prev = startIdx;
    let curr = nbs[0];

    while (curr !== startIdx) {
      pts.push({x: curr % w, y: Math.floor(curr / w)});
      visitedDeg2[curr] = 1;
      const nexts = getNeighbors(curr).filter((n) => n !== prev && visitedDeg2[n] === 0);
      if (nexts.length === 0) break;
      prev = curr;
      curr = nexts[0];
    }

    if (curr === startIdx && pts.length >= 4) {
      pts.push({...pts[0]});
    }
    if (pts.length >= 3) {
      polylines.push(pts);
    }
  }

  return polylines;
}

/**
 * Merge polylines whose open endpoints are nearly touching and collinear (small chalk skips).
 */
function mergeSmoothJunctionPolylines(
  polylines: Point[][],
  maxGap = 5,
  minCosDot = 0.72
): Point[][] {
  const list = polylines.filter((p) => p.length >= 2).map((p) => [...p]);
  let mergedAny = true;

  const isClosed = (p: Point[]) =>
    p.length >= 6 && Math.hypot(p[0].x - p[p.length - 1].x, p[0].y - p[p.length - 1].y) < 3;

  const getStartTangent = (p: Point[]) => {
    const k = Math.min(p.length - 1, 6);
    const dx = p[k].x - p[0].x;
    const dy = p[k].y - p[0].y;
    const len = Math.hypot(dx, dy) || 1;
    return {x: dx / len, y: dy / len};
  };

  const getEndTangent = (p: Point[]) => {
    const k = Math.max(0, p.length - 1 - 6);
    const dx = p[p.length - 1].x - p[k].x;
    const dy = p[p.length - 1].y - p[k].y;
    const len = Math.hypot(dx, dy) || 1;
    return {x: dx / len, y: dy / len};
  };

  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < list.length && !mergedAny; i++) {
      if (isClosed(list[i])) continue;
      for (let j = i + 1; j < list.length && !mergedAny; j++) {
        if (isClosed(list[j])) continue;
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

        if (Math.hypot(aEnd.x - bStart.x, aEnd.y - bStart.y) <= maxGap) {
          const dot = tAEnd.x * tBStart.x + tAEnd.y * tBStart.y;
          if (dot > minCosDot) {
            list[i] = [...a, ...b.slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
        if (Math.hypot(aEnd.x - bEnd.x, aEnd.y - bEnd.y) <= maxGap) {
          const dot = tAEnd.x * -tBEnd.x + tAEnd.y * -tBEnd.y;
          if (dot > minCosDot) {
            list[i] = [...a, ...[...b].reverse().slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
        if (Math.hypot(bEnd.x - aStart.x, bEnd.y - aStart.y) <= maxGap) {
          const dot = tBEnd.x * tAStart.x + tBEnd.y * tAStart.y;
          if (dot > minCosDot) {
            list[i] = [...b, ...a.slice(1)];
            list.splice(j, 1);
            mergedAny = true;
            continue;
          }
        }
        if (Math.hypot(aStart.x - bStart.x, aStart.y - bStart.y) <= maxGap) {
          const dot = -tAStart.x * tBStart.x + -tAStart.y * tBStart.y;
          if (dot > minCosDot) {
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
 * Safely chain strictly adjacent, collinear broken strokes without bridging empty floor,
 * and rotate closed loops to start naturally near the top center.
 */
function chainMinimalTutorialStrokes(strokes: Stroke[]): Stroke[] {
  const list = strokes.filter((s) => s.length >= 2).map((s) => s.map((p) => ({...p})));
  const maxChainGap = 0.018;
  const closeLoopGap = 0.022;

  const isClosedLoop = (s: Stroke) =>
    s.length >= 8 && Math.hypot(s[0].x - s[s.length - 1].x, s[0].y - s[s.length - 1].y) < 0.015;

  const startDir = (s: Stroke): Point => {
    const k = Math.min(s.length - 1, 5);
    const dx = s[k].x - s[0].x;
    const dy = s[k].y - s[0].y;
    const l = Math.hypot(dx, dy) || 1;
    return {x: dx / l, y: dy / l};
  };

  const endDir = (s: Stroke): Point => {
    const k = Math.max(0, s.length - 1 - 5);
    const dx = s[s.length - 1].x - s[k].x;
    const dy = s[s.length - 1].y - s[k].y;
    const l = Math.hypot(dx, dy) || 1;
    return {x: dx / l, y: dy / l};
  };

  let changed = true;
  while (changed) {
    changed = false;
    let bestI = -1;
    let bestJ = -1;
    let bestMode: 'end-start' | 'end-end' | 'start-end' | 'start-start' = 'end-start';
    let bestScore = Infinity;

    for (let i = 0; i < list.length; i++) {
      if (isClosedLoop(list[i])) continue;
      for (let j = i + 1; j < list.length; j++) {
        if (isClosedLoop(list[j])) continue;
        const a = list[i];
        const b = list[j];
        const a0 = a[0];
        const a1 = a[a.length - 1];
        const b0 = b[0];
        const b1 = b[b.length - 1];

        const tA0 = startDir(a);
        const tA1 = endDir(a);
        const tB0 = startDir(b);
        const tB1 = endDir(b);

        const candidates: Array<{
          dist: number;
          dot: number;
          mode: 'end-start' | 'end-end' | 'start-end' | 'start-start';
        }> = [
          {dist: Math.hypot(a1.x - b0.x, a1.y - b0.y), dot: tA1.x * tB0.x + tA1.y * tB0.y, mode: 'end-start'},
          {dist: Math.hypot(a1.x - b1.x, a1.y - b1.y), dot: tA1.x * -tB1.x + tA1.y * -tB1.y, mode: 'end-end'},
          {dist: Math.hypot(b1.x - a0.x, b1.y - a0.y), dot: tB1.x * tA0.x + tB1.y * tA0.y, mode: 'start-end'},
          {dist: Math.hypot(a0.x - b0.x, a0.y - b0.y), dot: -tA0.x * tB0.x + -tA0.y * tB0.y, mode: 'start-start'},
        ];

        for (const c of candidates) {
          if (c.dist <= maxChainGap && c.dot >= 0.72) {
            const score = c.dist - c.dot * 0.008;
            if (score < bestScore) {
              bestScore = score;
              bestI = i;
              bestJ = j;
              bestMode = c.mode;
            }
          }
        }
      }
    }

    if (bestI !== -1 && bestJ !== -1) {
      const a = list[bestI];
      const b = list[bestJ];
      if (bestMode === 'end-start') {
        list[bestI] = [...a, ...b];
      } else if (bestMode === 'end-end') {
        list[bestI] = [...a, ...[...b].reverse()];
      } else if (bestMode === 'start-end') {
        list[bestI] = [...b, ...a];
      } else {
        list[bestI] = [...[...a].reverse(), ...b];
      }
      list.splice(bestJ, 1);
      changed = true;
    }
  }

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.length >= 8) {
      const d = Math.hypot(s[0].x - s[s.length - 1].x, s[0].y - s[s.length - 1].y);
      if (d <= closeLoopGap) {
        if (d > 0.002) s.push({...s[0]});
        // Rotate closed loop so drawing begins naturally near the top-center
        const ring = s.slice(0, -1);
        let bestIdx = 0;
        let bestRank = Infinity;
        for (let k = 0; k < ring.length; k++) {
          const rank = ring[k].y + Math.abs(ring[k].x) * 0.25;
          if (rank < bestRank) {
            bestRank = rank;
            bestIdx = k;
          }
        }
        const rotated = [...ring.slice(bestIdx), ...ring.slice(0, bestIdx)];
        rotated.push({...rotated[0]});
        list[i] = rotated;
      }
    }
  }

  return list;
}

function strokeArcLength(s: Stroke): number {
  let len = 0;
  for (let i = 1; i < s.length; i++) {
    len += Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y);
  }
  return len;
}

interface OrientedSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
}

function resampleStrokeOriented(s: Stroke, step = 0.018): OrientedSample[] {
  if (s.length < 2) return [];
  const rawPts: Point[] = [{...s[0]}];
  let acc = 0;
  for (let i = 1; i < s.length; i++) {
    const d = Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y);
    acc += d;
    if (acc >= step || i === s.length - 1) {
      rawPts.push({...s[i]});
      acc = 0;
    }
  }
  return rawPts.map((p, i) => {
    const a = rawPts[Math.max(0, i - 1)];
    const b = rawPts[Math.min(rawPts.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return {x: p.x, y: p.y, tx: dx / len, ty: dy / len};
  });
}

function pointOverlapRatio(
  candidate: Stroke,
  existingSamples: OrientedSample[][],
  radius: number,
  minAbsDirDot = 0.68
): number {
  const samples = resampleStrokeOriented(candidate, 0.018);
  if (samples.length === 0 || existingSamples.length === 0) return 0;
  const rSq = radius * radius;
  let hits = 0;
  for (const p of samples) {
    let matched = false;
    for (const ex of existingSamples) {
      for (const q of ex) {
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        if (dx * dx + dy * dy <= rSq) {
          const dirDot = Math.abs(p.tx * q.tx + p.ty * q.ty);
          if (dirDot >= minAbsDirDot) {
            matched = true;
            break;
          }
        }
      }
      if (matched) break;
    }
    if (matched) hits++;
  }
  return hits / samples.length;
}

/**
 * Remove genuine parallel double-traced strokes without chewing gaps into valid X-crossings.
 */
function deduplicateOverlappingStrokes(strokes: Stroke[]): Stroke[] {
  const sorted = [...strokes].sort((a, b) => strokeArcLength(b) - strokeArcLength(a));
  const kept: Stroke[] = [];
  const keptSamples: OrientedSample[][] = [];
  const overlapRadius = 0.036;

  for (const cand of sorted) {
    if (cand.length < 2 || strokeArcLength(cand) < 0.035) continue;
    if (kept.length > 0 && pointOverlapRatio(cand, keptSamples, overlapRadius, 0.68) >= 0.58) {
      continue;
    }
    kept.push(cand);
    keptSamples.push(resampleStrokeOriented(cand, 0.018));
  }

  return kept;
}

/**
 * Align detected chukkalu dots onto clean rows & columns (1D clustering along X and Y).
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

  const symStrokes: Stroke[] = [];
  const symSamples: OrientedSample[][] = [];
  const pushIfUnique = (cand: Stroke) => {
    if (cand.length < 2) return;
    if (symSamples.length > 0 && pointOverlapRatio(cand, symSamples, 0.05, 0.65) >= 0.52) {
      return;
    }
    symStrokes.push(cand);
    symSamples.push(resampleStrokeOriented(cand, 0.02));
  };

  if (symmetry === 'mirror-x') {
    const leftDots = dots.filter((d) => d.x <= 0.04);
    const rightDots = dots.filter((d) => d.x >= -0.04);
    const seedDots = leftDots.length >= rightDots.length ? leftDots : rightDots;
    const symDots = dedupeDots([
      ...seedDots,
      ...seedDots.map((d) => ({x: -d.x, y: d.y})),
    ]);

    const sorted = [...strokes].sort((a, b) => strokeArcLength(b) - strokeArcLength(a));
    for (const s of sorted) {
      const midX = s.reduce((acc, p) => acc + p.x, 0) / s.length;
      if (leftDots.length >= rightDots.length ? midX <= 0.06 : midX >= -0.06) {
        pushIfUnique(s);
        pushIfUnique(s.map((p) => ({x: -p.x, y: p.y})));
      }
    }
    return {dots: symDots, strokes: symStrokes.length > 0 ? symStrokes : strokes};
  }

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

  const sorted = [...strokes].sort((a, b) => strokeArcLength(b) - strokeArcLength(a));
  for (const s of sorted) {
    const mid = s[Math.floor(s.length / 2)];
    if (mid.x <= 0.12 && mid.y <= 0.12) {
      for (let k = 0; k < 4; k++) {
        pushIfUnique(s.map((p) => rot(p, k)));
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
      ? Math.hypot(mid.x, mid.y) - Math.min(0.18, strokeArcLength(s) * 0.12)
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

  const maxDim = 600;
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

  const radius = Math.max(16, Math.round(Math.min(w, h) * 0.055));
  const localDelta = 40 - (options.sensitivity / 100) * 31;
  const globalBgSignal =
    detectedPolarity === 'dark-on-light' ? Math.max(0, 255 - medianLum) : Math.max(0, medianLum);
  const globalFloor = globalBgSignal + Math.max(10, localDelta * 0.72);

  const mask = new Uint8Array(totalPixels);
  const localMeans = new Float32Array(totalPixels);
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
      const idx = y * w + x;
      localMeans[idx] = localMean;
      const val = blurred[idx];

      if (val > localMean + localDelta && val > globalFloor) {
        mask[idx] = 1;
      }
    }
  }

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

  const visited = new Uint8Array(totalPixels);
  const rawLineMask = new Uint8Array(closedMask);
  const candidateDots: Array<{pt: Point; area: number; meanEx: number; maxEx: number}> = [];
  const lineComps: Array<{
    area: number;
    bw: number;
    bh: number;
    cx: number;
    cy: number;
    meanEx: number;
    maxEx: number;
    pixels: Int32Array;
  }> = [];

  const minNoiseArea = Math.max(6, Math.round(6 + (options.cleanNoise / 100) * 72));
  const maxDotDim = Math.round(Math.min(w, h) * (0.028 + (options.dotRadiusBias / 100) * 0.055));
  const minDotArea = Math.max(12, Math.round(minNoiseArea * 0.5));
  const queue = new Int32Array(totalPixels);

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
      let exSum = 0;
      let maxEx = 0;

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
        const ex = blurred[curr] - localMeans[curr];
        exSum += ex;
        if (ex > maxEx) maxEx = ex;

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
      const meanEx = exSum / area;

      const isEdgeBar =
        options.ignoreEdgeBars &&
        ((bw > w * 0.68 && (minY <= 6 || maxY >= h - 7) && bh < h * 0.16) ||
          (bh > h * 0.68 && (minX <= 6 || maxX >= w - 7) && bw < w * 0.16));

      const isDot =
        options.detectDots &&
        !isEdgeBar &&
        area >= minDotArea &&
        bw <= maxDotDim &&
        bh <= maxDotDim &&
        aspect <= 1.9 &&
        fillRatio >= 0.44;
      const isNoise = isEdgeBar || (!isDot && area < minNoiseArea);

      if (isNoise) {
        for (let k = 0; k < tail; k++) rawLineMask[queue[k]] = 0;
      } else if (isDot) {
        for (let k = 0; k < tail; k++) rawLineMask[queue[k]] = 0;
        candidateDots.push({pt: {x: sumX / area, y: sumY / area}, area, meanEx, maxEx});
      } else {
        lineComps.push({
          area,
          bw,
          bh,
          cx: sumX / area,
          cy: sumY / area,
          meanEx,
          maxEx,
          pixels: queue.slice(0, tail),
        });
      }
    }
  }

  // Identify primary muggu line structure and reject isolated low-contrast floor/glare speckles
  const minDim = Math.min(w, h);
  let maxLineArea = 0;
  for (const c of lineComps) {
    if (c.area > maxLineArea) maxLineArea = c.area;
  }
  const majorComps = lineComps.filter((c) => c.area >= Math.max(150, maxLineArea * 0.03));

  let refLineMeanEx = 0;
  let refLineMaxEx = 0;
  let refWeight = 0;
  const majorLineSamples: Point[] = [];
  for (const mc of majorComps) {
    refLineMeanEx += mc.meanEx * mc.area;
    refLineMaxEx += mc.maxEx * mc.area;
    refWeight += mc.area;
    for (let k = 0; k < mc.pixels.length; k += 8) {
      const idx = mc.pixels[k];
      majorLineSamples.push({x: idx % w, y: Math.floor(idx / w)});
    }
  }
  if (refWeight > 0) {
    refLineMeanEx /= refWeight;
    refLineMaxEx /= refWeight;
  }

  const distToMainLines = (pt: Point): number => {
    if (majorLineSamples.length === 0) return 0;
    let minSq = Infinity;
    for (const sp of majorLineSamples) {
      const dx = pt.x - sp.x;
      const dy = pt.y - sp.y;
      const sq = dx * dx + dy * dy;
      if (sq < minSq) minSq = sq;
    }
    return Math.sqrt(minSq);
  };

  if (majorComps.length > 0) {
    const smallAreaCutoff = Math.max(260, maxLineArea * 0.025);
    const maxSpeckDim = minDim * 0.14;
    const maxSpeckDist = Math.max(28, minDim * 0.068);
    for (const c of lineComps) {
      if (c.area < smallAreaCutoff && Math.max(c.bw, c.bh) < maxSpeckDim) {
        const weakContrast = c.maxEx < refLineMaxEx * 0.5 || c.meanEx < refLineMeanEx * 0.56;
        const farFromLines = distToMainLines({x: c.cx, y: c.cy}) > maxSpeckDist;
        if (weakContrast || farFromLines) {
          for (let k = 0; k < c.pixels.length; k++) {
            rawLineMask[c.pixels[k]] = 0;
          }
        }
      }
    }
  }

  // Filter candidate dots by contrast, proximity to main muggu lines, and uniform dot area
  let filteredDots = candidateDots;
  if (filteredDots.length >= 4) {
    const sortedMean = filteredDots.map((d) => d.meanEx).sort((a, b) => a - b);
    const sortedMax = filteredDots.map((d) => d.maxEx).sort((a, b) => a - b);
    const p75Idx = Math.min(sortedMean.length - 1, Math.floor(sortedMean.length * 0.75));
    const dotMeanRef = sortedMean[p75Idx];
    const dotMaxRef = sortedMax[p75Idx];

    const meanThresh = Math.max(dotMeanRef * 0.64, refWeight > 0 ? refLineMeanEx * 0.56 : 0);
    const maxThresh = Math.max(dotMaxRef * 0.54, refWeight > 0 ? refLineMaxEx * 0.45 : 0);

    const highContrastDots = filteredDots.filter(
      (d) => d.meanEx >= meanThresh && d.maxEx >= maxThresh
    );
    if (highContrastDots.length >= 3) {
      filteredDots = highContrastDots;
    }
  }

  if (majorLineSamples.length > 0 && filteredDots.length > 0) {
    const maxDotDist = Math.max(40, minDim * 0.075);
    const nearLineDots = filteredDots.filter((d) => distToMainLines(d.pt) <= maxDotDist);
    if (nearLineDots.length >= 2) {
      filteredDots = nearLineDots;
    }
  }

  let rawDots: Point[] = [];
  if (filteredDots.length >= 4) {
    const sortedAreas = filteredDots.map((d) => d.area).sort((a, b) => a - b);
    const medianArea = sortedAreas[Math.floor(sortedAreas.length / 2)];
    for (const cd of filteredDots) {
      if (cd.area >= medianArea * 0.35 && cd.area <= medianArea * 2.2) {
        rawDots.push(cd.pt);
      }
    }
  } else {
    rawDots = filteredDots.map((cd) => cd.pt);
  }

  // Pad mask by 8px before thinning so border-touching muggu loops thin cleanly
  const pad = 8;
  const pw = w + pad * 2;
  const ph = h + pad * 2;
  const paddedRaw = new Uint8Array(pw * ph);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      paddedRaw[(y + pad) * pw + (x + pad)] = rawLineMask[y * w + x];
    }
  }
  const paddedLineMask = sealLineMaskForSingleSkeleton(paddedRaw, pw, ph);

  const previewOut = wctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      if (paddedLineMask[(y + pad) * pw + (x + pad)] === 1) {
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
  }
  wctx.putImageData(previewOut, 0, 0);
  for (const d of rawDots) {
    wctx.fillStyle = '#fbbf24';
    wctx.beginPath();
    wctx.arc(d.x, d.y, 4, 0, Math.PI * 2);
    wctx.fill();
  }
  const previewDataUrl = workCanvas.toDataURL('image/png');

  const rawSkel = zhangSuenThinning(paddedLineMask, pw, ph);
  const prunedSkel = pruneSkeletonSpurs(rawSkel, pw, ph, 9);
  const cleanSkel = removeRedundantCorners(prunedSkel, pw, ph);
  const rawPolylines = extractPolylines(cleanSkel, pw, ph).map((poly) =>
    poly.map((pt) => ({x: pt.x - pad, y: pt.y - pad}))
  );
  const mergedPolylines = mergeSmoothJunctionPolylines(rawPolylines, 5, 0.72);

  const minStrokePts = Math.max(8, Math.round(8 + (options.cleanNoise / 100) * 20));
  const filteredPolylines = mergedPolylines.filter((poly) => poly.length >= minStrokePts);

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
  for (const s of filteredPolylines) {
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

  let normStrokes: Stroke[] = filteredPolylines.map((s) =>
    s.map((p) => ({
      x: (p.x - cx) * normScale,
      y: (p.y - cy) * normScale,
    }))
  );

  // Chain collinear close breaks into minimal continuous paths, then eliminate overlapping lines
  normStrokes = chainMinimalTutorialStrokes(normStrokes);
  normStrokes = deduplicateOverlappingStrokes(normStrokes);

  // Simplify and fit smooth Catmull-Rom splines while preserving crisp petal tips
  const rdpEpsNorm = (0.9 + (options.smoothness / 100) * 2.2) * normScale;
  const splineSamples = options.smoothness > 15 ? Math.round(4 + (options.smoothness / 100) * 5) : 1;
  normStrokes = normStrokes
    .map((s) => {
      const simplified = rdpSimplify(s, rdpEpsNorm);
      return splineSamples > 1 ? fitCatmullRomSpline(simplified, splineSamples, 0.03) : simplified;
    })
    .filter((s) => s.length >= 2);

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
