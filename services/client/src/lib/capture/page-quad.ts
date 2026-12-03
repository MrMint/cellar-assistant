/**
 * A menu page's four corners, found in a photo and flattened out of it.
 *
 * A menu photographed at an angle reaches the menu read as a trapezoid: the
 * far lines small and slanted, the near ones large, and the table around it
 * read as noise. Menu capture finds the page here, lets the person drag its
 * corners, and warps it into a flat rectangle before the upload.
 *
 * Everything in this file is pure arithmetic on numbers and typed arrays, so
 * it is tested without a canvas (`page-quad.test.ts`); the browser glue is
 * `page-image.ts`. Hand-written rather than OpenCV.js: the detector is a
 * threshold, a flood fill, a convex hull and a homography — a few kilobytes —
 * where `opencv.js` is a ~9 MB script to download on a phone before the first
 * menu could be framed.
 */

export type Point = { x: number; y: number };

/** Corners in reading order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point];

/** A 3×3 projective matrix, row-major, with the last element fixed at 1. */
export type Homography = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** Corner names, in `Quad` order, for labels and keys. */
export const CORNER_NAMES = [
  "Top-left",
  "Top-right",
  "Bottom-right",
  "Bottom-left",
] as const;

const cross = (o: Point, a: Point, b: Point): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** The shoelace area of a polygon, always positive. */
export const polygonArea = (points: readonly Point[]): number => {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index] as Point;
    const b = points[(index + 1) % points.length] as Point;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
};

/**
 * Four points in any order as a `Quad`: sorted around their centroid, then
 * rotated so the corner nearest the top-left (smallest x + y) leads. Works for
 * any convex four, however the page is turned short of a quarter turn.
 */
export const orderQuad = (points: readonly Point[]): Quad => {
  if (points.length !== 4) throw new Error("A quad has four corners.");
  const cx = points.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / 4;
  // Image y grows downward, so increasing atan2 runs clockwise on screen:
  // top-left → top-right → bottom-right → bottom-left.
  const around = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  let lead = 0;
  for (let index = 1; index < 4; index += 1) {
    const p = around[index] as Point;
    const best = around[lead] as Point;
    if (p.x + p.y < best.x + best.y) lead = index;
  }
  const at = (offset: number) => around[(lead + offset) % 4] as Point;
  return [at(0), at(1), at(2), at(3)];
};

/** Whether the four corners, in order, make a convex quadrilateral. */
export const isConvexQuad = (quad: Quad): boolean => {
  let sign = 0;
  for (let index = 0; index < 4; index += 1) {
    const turn = cross(
      quad[index] as Point,
      quad[(index + 1) % 4] as Point,
      quad[(index + 2) % 4] as Point,
    );
    if (turn === 0) return false;
    const next = Math.sign(turn);
    if (sign !== 0 && next !== sign) return false;
    sign = next;
  }
  return true;
};

/** The smallest interior angle of a quad, in degrees. */
export const smallestAngle = (quad: Quad): number => {
  let smallest = 180;
  for (let index = 0; index < 4; index += 1) {
    const prev = quad[(index + 3) % 4] as Point;
    const here = quad[index] as Point;
    const next = quad[(index + 1) % 4] as Point;
    const ax = prev.x - here.x;
    const ay = prev.y - here.y;
    const bx = next.x - here.x;
    const by = next.y - here.y;
    const lengths = Math.hypot(ax, ay) * Math.hypot(bx, by);
    if (lengths === 0) return 0;
    const cos = Math.min(1, Math.max(-1, (ax * bx + ay * by) / lengths));
    smallest = Math.min(smallest, (Math.acos(cos) * 180) / Math.PI);
  }
  return smallest;
};

/**
 * Solves `A x = b` by Gaussian elimination with partial pivoting; `null` when
 * the system is singular (three corners on one line).
 */
const solve = (a: number[][], b: number[]): number[] | null => {
  const n = b.length;
  const m = a.map((row, index) => [...row, b[index] as number]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (
        Math.abs((m[row] as number[])[col] as number) >
        Math.abs((m[pivot] as number[])[col] as number)
      ) {
        pivot = row;
      }
    }
    const pivotRow = m[pivot] as number[];
    if (Math.abs(pivotRow[col] as number) < 1e-12) return null;
    m[pivot] = m[col] as number[];
    m[col] = pivotRow;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const target = m[row] as number[];
      const factor = (target[col] as number) / (pivotRow[col] as number);
      if (factor === 0) continue;
      for (let k = col; k <= n; k += 1) {
        target[k] = (target[k] as number) - factor * (pivotRow[k] as number);
      }
    }
  }
  return m.map((row, index) => (row[n] as number) / (row[index] as number));
};

/**
 * The homography taking each `from` corner onto the matching `to` corner
 * (the direct linear transform on four pairs). `null` for a degenerate quad.
 */
export const homography = (from: Quad, to: Quad): Homography | null => {
  const a: number[][] = [];
  const b: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const { x, y } = from[index] as Point;
    const { x: u, y: v } = to[index] as Point;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  if (h === null || h.some((value) => !Number.isFinite(value))) return null;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return [h0, h1, h2, h3, h4, h5, h6, h7, 1];
};

/** A point carried through a homography. */
export const applyHomography = (h: Homography, p: Point): Point => {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / w,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / w,
  };
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A typical phone main camera's focal length, as a share of the long side. */
const PHONE_FOCAL = 0.75;
/**
 * An edge pair whose page axis leans less than this (tangent, ≈ 3°) out of
 * the image plane is treated as parallel: its vanishing point is too far off
 * to solve a focal length from.
 */
const PARALLEL_TOLERANCE = 0.05;

/**
 * The page's true width ÷ height, recovered from where its corners landed in
 * a pinhole photo with the principal point at the frame's centre (Zhang & He,
 * "Whiteboard scanning and image enhancement", 2007). The focal length is
 * solved from the quad itself, so no camera data is needed. `null` when the
 * quad cannot say (a degenerate shape, or a solution with no real focal
 * length): the caller falls back to measuring edges.
 */
export const pageAspect = (
  quad: Quad,
  frame: { width: number; height: number },
): number | null => {
  const u0 = frame.width / 2;
  const v0 = frame.height / 2;
  const [tl, tr, br, bl] = quad;
  const m = (p: Point): [number, number, number] => [p.x - u0, p.y - v0, 1];
  const m1 = m(tl);
  const m2 = m(tr);
  const m3 = m(bl);
  const m4 = m(br);
  const crossV = (a: number[], b: number[]) => [
    (a[1] as number) * (b[2] as number) - (a[2] as number) * (b[1] as number),
    (a[2] as number) * (b[0] as number) - (a[0] as number) * (b[2] as number),
    (a[0] as number) * (b[1] as number) - (a[1] as number) * (b[0] as number),
  ];
  const dot = (a: number[], b: number[]) =>
    (a[0] as number) * (b[0] as number) +
    (a[1] as number) * (b[1] as number) +
    (a[2] as number) * (b[2] as number);
  const d2 = dot(crossV(m2, m4), m3);
  const d3 = dot(crossV(m3, m4), m2);
  if (d2 === 0 || d3 === 0) return null;
  const k2 = dot(crossV(m1, m4), m3) / d2;
  const k3 = dot(crossV(m1, m4), m2) / d3;
  const n2 = m2.map((v, i) => k2 * v - (m1[i] as number));
  const n3 = m3.map((v, i) => k3 * v - (m1[i] as number));
  const [n2x, n2y, n2z] = n2 as [number, number, number];
  const [n3x, n3y, n3z] = n3 as [number, number, number];
  // The focal length is solvable only when both pairs of opposite edges
  // converge. A page square to the camera along one axis leaves it
  // unobservable (or a near-parallel pair leaves it ill-conditioned), and a
  // phone's main camera is then the best guess: about a 26 mm-equivalent lens,
  // f ≈ 0.75 × the photo's long side.
  const longSide = Math.max(frame.width, frame.height);
  // The tangent of the angle between the page axis and the image plane.
  const converges = (n: [number, number, number]) =>
    Math.abs(n[2]) * PHONE_FOCAL * longSide >
    PARALLEL_TOLERANCE * Math.hypot(n[0], n[1]);
  let f2 = (PHONE_FOCAL * longSide) ** 2;
  if (converges([n2x, n2y, n2z]) && converges([n3x, n3y, n3z])) {
    const solved = -(n2x * n3x + n2y * n3y) / (n2z * n3z);
    const plausible =
      solved > (0.3 * longSide) ** 2 && solved < (4 * longSide) ** 2;
    if (plausible) f2 = solved;
  }
  const ratio = Math.sqrt(
    ((n2x ** 2 + n2y ** 2) / f2 + n2z ** 2) /
      ((n3x ** 2 + n3y ** 2) / f2 + n3z ** 2),
  );
  return Number.isFinite(ratio) && ratio > 0.1 && ratio < 10 ? ratio : null;
};

/**
 * The flat page's size in pixels: the page's own proportions when the photo
 * gives them (`pageAspect`), else the longer of each pair of opposite edges.
 * Either way the larger side keeps its measured length, so no line is
 * squeezed, and the whole is scaled down to fit within `maxSide`.
 */
export const flatSize = (
  quad: Quad,
  maxSide: number,
  frame?: { width: number; height: number },
): { width: number; height: number } => {
  const [tl, tr, br, bl] = quad;
  let width = Math.max(distance(tl, tr), distance(bl, br));
  let height = Math.max(distance(tl, bl), distance(tr, br));
  const ratio = frame === undefined ? null : pageAspect(quad, frame);
  if (ratio !== null) {
    if (height * ratio >= width) width = height * ratio;
    else height = width / ratio;
  }
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/**
 * The page flattened: each output pixel is traced back through the inverse
 * homography into the source and sampled bilinearly. RGBA in, RGBA out —
 * `ImageData.data` in the browser, any `Uint8ClampedArray` here.
 */
export const warpPerspective = (
  source: { data: Uint8ClampedArray; width: number; height: number },
  quad: Quad,
  size: { width: number; height: number },
): Uint8ClampedArray | null => {
  const { width, height } = size;
  const flat: Quad = [
    { x: 0, y: 0 },
    { x: width - 1, y: 0 },
    { x: width - 1, y: height - 1 },
    { x: 0, y: height - 1 },
  ];
  const back = homography(flat, quad);
  if (back === null) return null;
  const out = new Uint8ClampedArray(width * height * 4);
  const { data, width: sw, height: sh } = source;
  const maxX = sw - 1;
  const maxY = sh - 1;
  for (let y = 0; y < height; y += 1) {
    // The row's numerators and denominator grow linearly in x.
    let nx = back[1] * y + back[2];
    let ny = back[4] * y + back[5];
    let nw = back[7] * y + back[8];
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(maxX, Math.max(0, nx / nw));
      const sy = Math.min(maxY, Math.max(0, ny / nw));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(maxX, x0 + 1);
      const y1 = Math.min(maxY, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        const top =
          (data[i00 + c] as number) * (1 - fx) + (data[i10 + c] as number) * fx;
        const bottom =
          (data[i01 + c] as number) * (1 - fx) + (data[i11 + c] as number) * fx;
        out[o + c] = top * (1 - fy) + bottom * fy;
      }
      nx += back[0];
      ny += back[3];
      nw += back[6];
    }
  }
  return out;
};

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** The longest side the detector looks at; `page-image.ts` downscales to it. */
export const DETECT_SIDE = 256;

/**
 * How sure a detection must be to be shown. Below either, the photo goes
 * through uncropped and the person never sees a frame.
 */
export const DETECT_LIMITS = {
  /** The page covers at least this share of the frame… */
  minCoverage: 0.12,
  /** …and at most this: a page filling the frame needs no crop. */
  maxCoverage: 0.92,
  /** The blob fills its hull: one sheet, not a page merged with a tablecloth. */
  minSolidity: 0.85,
  /** The four corners cover the hull: the shape really has four sides. */
  minQuadFit: 0.9,
  /** No corner sharper than this (degrees): a page seen at an angle, not a sliver. */
  minAngle: 35,
} as const;

export type PageDetection = {
  /** In the detector frame's pixels; divide by its size for a fraction. */
  quad: Quad;
  /** 0–1: how well the found shape behaves like one flat sheet. */
  confidence: number;
};

/** A 3×3 box blur, twice (≈ Gaussian), on a luminance plane. */
const blur = (gray: Float32Array, width: number, height: number) => {
  let src = gray;
  for (let pass = 0; pass < 2; pass += 1) {
    const dst = new Float32Array(src.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            sum += src[yy * width + xx] as number;
            count += 1;
          }
        }
        dst[y * width + x] = sum / count;
      }
    }
    src = dst;
  }
  return src;
};

/** Otsu's threshold over 0–255 luminance. */
export const otsuThreshold = (gray: ArrayLike<number>): number => {
  const histogram = new Array<number>(256).fill(0);
  for (let index = 0; index < gray.length; index += 1) {
    const bin = Math.min(255, Math.max(0, Math.round(gray[index] as number)));
    histogram[bin] = (histogram[bin] as number) + 1;
  }
  const total = gray.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t += 1) sumAll += t * (histogram[t] as number);
  let sumBelow = 0;
  let weightBelow = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t += 1) {
    weightBelow += histogram[t] as number;
    if (weightBelow === 0) continue;
    const weightAbove = total - weightBelow;
    if (weightAbove === 0) break;
    sumBelow += t * (histogram[t] as number);
    const meanBelow = sumBelow / weightBelow;
    const meanAbove = (sumAll - sumBelow) / weightAbove;
    const between = weightBelow * weightAbove * (meanBelow - meanAbove) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
};

/**
 * Fills the holes in `mask`: every 0 the frame's border cannot reach becomes
 * a 1, so the lines of text on a page count as page.
 */
const fillHoles = (mask: Uint8Array, width: number, height: number) => {
  const outside = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let top = 0;
  const seed = (at: number) => {
    if (mask[at] === 0 && outside[at] === 0) {
      outside[at] = 1;
      stack[top++] = at;
    }
  };
  for (let x = 0; x < width; x += 1) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  while (top > 0) {
    const at = stack[--top] as number;
    const x = at % width;
    if (x > 0) seed(at - 1);
    if (x < width - 1) seed(at + 1);
    if (at >= width) seed(at - width);
    if (at < mask.length - width) seed(at + width);
  }
  for (let index = 0; index < mask.length; index += 1) {
    if (outside[index] === 0) mask[index] = 1;
  }
};

/** The largest 4-connected component of `mask`, as its boundary-ish points. */
const largestComponent = (
  mask: Uint8Array,
  width: number,
  height: number,
): { count: number; points: Point[] } => {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let bestCount = 0;
  let bestPoints: Point[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (mask[start] === 0 || seen[start] === 1) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let count = 0;
    // Only each row's two ends can be hull vertices: keep those.
    const rowMin = new Map<number, number>();
    const rowMax = new Map<number, number>();
    while (top > 0) {
      const at = stack[--top] as number;
      count += 1;
      const x = at % width;
      const y = (at - x) / width;
      if (x < (rowMin.get(y) ?? width)) rowMin.set(y, x);
      if (x > (rowMax.get(y) ?? -1)) rowMax.set(y, x);
      const push = (next: number) => {
        if (mask[next] === 1 && seen[next] === 0) {
          seen[next] = 1;
          stack[top++] = next;
        }
      };
      if (x > 0) push(at - 1);
      if (x < width - 1) push(at + 1);
      if (y > 0) push(at - width);
      if (y < height - 1) push(at + width);
    }
    if (count > bestCount) {
      bestCount = count;
      bestPoints = [];
      const points: Point[] = [];
      rowMin.forEach((x, y) => {
        // Pixel corners, so a one-pixel-wide row still has an extent.
        points.push({ x, y }, { x, y: y + 1 });
        const right = (rowMax.get(y) ?? x) + 1;
        points.push({ x: right, y }, { x: right, y: y + 1 });
      });
      bestPoints = points;
    }
  }
  return { count: bestCount, points: bestPoints };
};

/** Andrew's monotone chain; counter-clockwise in image coordinates. */
export const convexHull = (points: readonly Point[]): Point[] => {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const lower: Point[] = [];
  for (const p of sorted) {
    while (
      lower.length >= 2 &&
      cross(
        lower[lower.length - 2] as Point,
        lower[lower.length - 1] as Point,
        p,
      ) <= 0
    ) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const p = sorted[index] as Point;
    while (
      upper.length >= 2 &&
      cross(
        upper[upper.length - 2] as Point,
        upper[upper.length - 1] as Point,
        p,
      ) <= 0
    ) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
};

/**
 * The four hull vertices enclosing the most area. A long hull is thinned to
 * its 40 most-turning vertices first, so the search stays at 40C4.
 */
export const largestQuadInHull = (hull: readonly Point[]): Quad | null => {
  let vertices = [...hull];
  const CAP = 40;
  if (vertices.length > CAP) {
    const turn = vertices.map((p, index) =>
      Math.abs(
        cross(
          vertices[(index + vertices.length - 1) % vertices.length] as Point,
          p,
          vertices[(index + 1) % vertices.length] as Point,
        ),
      ),
    );
    const keep = new Set(
      turn
        .map((value, index) => ({ value, index }))
        .sort((a, b) => b.value - a.value)
        .slice(0, CAP)
        .map(({ index }) => index),
    );
    vertices = vertices.filter((_, index) => keep.has(index));
  }
  const n = vertices.length;
  if (n < 4) return null;
  let best = 0;
  let found: Quad | null = null;
  for (let i = 0; i < n - 3; i += 1) {
    for (let j = i + 1; j < n - 2; j += 1) {
      for (let k = j + 1; k < n - 1; k += 1) {
        for (let l = k + 1; l < n; l += 1) {
          const quad = [vertices[i], vertices[j], vertices[k], vertices[l]] as [
            Point,
            Point,
            Point,
            Point,
          ];
          const area = polygonArea(quad);
          if (area > best) {
            best = area;
            found = quad;
          }
        }
      }
    }
  }
  return found === null ? null : orderQuad(found);
};

/**
 * The page in a luminance frame (0–255, `width × height`, at most
 * `DETECT_SIDE` on a side): threshold either way round (a white page on a dark
 * table, or a dark menu card on a pale one), keep the largest blob, and fit
 * four corners to its hull. `null` unless the shape passes every
 * `DETECT_LIMITS` check — a low-confidence frame is never shown.
 */
export const detectPageQuad = (
  gray: ArrayLike<number>,
  width: number,
  height: number,
): PageDetection | null => {
  if (width < 16 || height < 16 || gray.length !== width * height) return null;
  const smooth = blur(Float32Array.from(gray), width, height);
  const threshold = otsuThreshold(smooth);
  const frameArea = width * height;
  let best: PageDetection | null = null;
  for (const bright of [true, false]) {
    const mask = new Uint8Array(frameArea);
    for (let index = 0; index < frameArea; index += 1) {
      const above = (smooth[index] as number) > threshold;
      mask[index] = above === bright ? 1 : 0;
    }
    fillHoles(mask, width, height);
    const blob = largestComponent(mask, width, height);
    const coverage = blob.count / frameArea;
    if (
      coverage < DETECT_LIMITS.minCoverage ||
      coverage > DETECT_LIMITS.maxCoverage
    ) {
      continue;
    }
    const hull = convexHull(blob.points);
    const hullArea = polygonArea(hull);
    if (hullArea === 0) continue;
    // A page reaching past the frame edge is still a page, but a hull that is
    // most of the frame is the background, not the sheet.
    if (hullArea / frameArea > DETECT_LIMITS.maxCoverage) continue;
    const solidity = blob.count / hullArea;
    if (solidity < DETECT_LIMITS.minSolidity) continue;
    const quad = largestQuadInHull(hull);
    if (quad === null || !isConvexQuad(quad)) continue;
    const quadFit = polygonArea(quad) / hullArea;
    if (quadFit < DETECT_LIMITS.minQuadFit) continue;
    if (smallestAngle(quad) < DETECT_LIMITS.minAngle) continue;
    const confidence = Math.min(1, solidity) * Math.min(1, quadFit);
    if (best === null || confidence > best.confidence) {
      best = { quad, confidence };
    }
  }
  return best;
};

/** A quad scaled by `sx`, `sy` — detector pixels to photo pixels, or to 0–1. */
export const scaleQuad = (quad: Quad, sx: number, sy: number): Quad =>
  quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as unknown as Quad;
