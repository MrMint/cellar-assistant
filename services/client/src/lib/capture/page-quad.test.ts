import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applyHomography,
  convexHull,
  detectPageQuad,
  flatSize,
  homography,
  isConvexQuad,
  largestQuadInHull,
  orderQuad,
  otsuThreshold,
  type Point,
  pageAspect,
  polygonArea,
  type Quad,
  scaleQuad,
  smallestAngle,
  warpPerspective,
} from "./page-quad.ts";

const close = (actual: number, expected: number, within = 1e-6) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${actual} is not within ${within} of ${expected}`,
  );

const square: Quad = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

/** A menu at an angle: the far (top) edge narrower than the near one. */
const angled: Quad = [
  { x: 70, y: 40 },
  { x: 175, y: 52 },
  { x: 205, y: 290 },
  { x: 28, y: 270 },
];

describe("quad ordering", () => {
  test("any order comes back top-left, top-right, bottom-right, bottom-left", () => {
    const shuffled = [square[2], square[0], square[3], square[1]];
    assert.deepEqual(orderQuad(shuffled), square);
    assert.deepEqual(
      orderQuad([angled[3], angled[1], angled[0], angled[2]]),
      angled,
    );
  });

  test("a page turned by 30° still leads with its top-left corner", () => {
    const turn = (p: Point): Point => {
      const a = Math.PI / 6;
      return {
        x: 100 + p.x * Math.cos(a) - p.y * Math.sin(a),
        y: 100 + p.x * Math.sin(a) + p.y * Math.cos(a),
      };
    };
    const page = square.map((p) => turn({ x: p.x * 8, y: p.y * 12 }));
    const ordered = orderQuad([page[3], page[1], page[2], page[0]] as Point[]);
    assert.deepEqual(ordered, page);
  });

  test("it refuses anything but four points", () => {
    assert.throws(() => orderQuad(square.slice(0, 3)));
  });

  test("convexity, angle and area", () => {
    assert.equal(isConvexQuad(square), true);
    assert.equal(isConvexQuad(angled), true);
    const bowtie: Quad = [square[0], square[2], square[1], square[3]];
    assert.equal(isConvexQuad(bowtie), false);
    close(smallestAngle(square), 90);
    close(polygonArea(square), 100);
  });
});

describe("homography", () => {
  test("maps each corner onto its partner", () => {
    const h = homography(square, angled);
    assert.ok(h !== null);
    for (let index = 0; index < 4; index += 1) {
      const p = applyHomography(h, square[index] as Point);
      close(p.x, (angled[index] as Point).x, 1e-6);
      close(p.y, (angled[index] as Point).y, 1e-6);
    }
  });

  test("keeps straight lines straight (the centre maps to the diagonals' crossing)", () => {
    const h = homography(square, angled);
    assert.ok(h !== null);
    const centre = applyHomography(h, { x: 5, y: 5 });
    // The image of the square's centre is where the quad's diagonals cross.
    const [a, b, c, d] = angled;
    const denominator = (a.x - c.x) * (b.y - d.y) - (a.y - c.y) * (b.x - d.x);
    const t =
      ((a.x - b.x) * (b.y - d.y) - (a.y - b.y) * (b.x - d.x)) / denominator;
    close(centre.x, a.x + t * (c.x - a.x), 1e-6);
    close(centre.y, a.y + t * (c.y - a.y), 1e-6);
  });

  test("the identity for a quad onto itself, and null for a degenerate one", () => {
    const h = homography(angled, angled);
    assert.ok(h !== null);
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((value, index) => {
      close(h[index] as number, value, 1e-9);
    });
    const line: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ];
    assert.equal(homography(square, line), null);
  });

  test("the flat size takes the longer of opposite edges, capped", () => {
    assert.deepEqual(flatSize(square, 100), { width: 10, height: 10 });
    const big = scaleQuad(square, 400, 300);
    assert.deepEqual(flatSize(big, 1920), { width: 1920, height: 1440 });
  });
});

/**
 * A page of `width × height` seen by a pinhole camera (focal `f`, principal
 * point at the frame's centre), tilted back by `tilt` and turned by `turn`
 * (radians), its centre `distance` in front of the lens — a menu on a table.
 */
const photographPage = (
  page: { width: number; height: number },
  frame: { width: number; height: number },
  {
    f,
    tilt,
    turn,
    distance,
  }: { f: number; tilt: number; turn: number; distance: number },
): Quad => {
  const corners = [
    [-page.width / 2, -page.height / 2],
    [page.width / 2, -page.height / 2],
    [page.width / 2, page.height / 2],
    [-page.width / 2, page.height / 2],
  ] as const;
  return corners.map(([x, y]) => {
    // Tilt about the x axis, then turn about the y axis.
    const y1 = y * Math.cos(tilt);
    const z1 = y * Math.sin(tilt);
    const x2 = x * Math.cos(turn) + z1 * Math.sin(turn);
    const z2 = -x * Math.sin(turn) + z1 * Math.cos(turn) + distance;
    return {
      x: frame.width / 2 + (f * x2) / z2,
      y: frame.height / 2 + (f * y1) / z2,
    };
  }) as unknown as Quad;
};

describe("the page's own proportions", () => {
  const frame = { width: 1440, height: 1920 };
  const menu = { width: 600, height: 1000 }; // 0.6, a long menu

  test("a menu photographed at an angle comes back at its true width ÷ height", () => {
    for (const pose of [
      { f: 1500, tilt: 0.6, turn: 0.2, distance: 1400 },
      { f: 1100, tilt: 0.35, turn: -0.3, distance: 1200 },
      { f: 1800, tilt: 0.75, turn: 0.12, distance: 1600 },
    ]) {
      const quad = photographPage(menu, frame, pose);
      const ratio = pageAspect(quad, frame);
      assert.ok(ratio !== null);
      close(ratio, 0.6, 0.6 * 0.02);
      const size = flatSize(quad, 1920, frame);
      close(size.width / size.height, 0.6, 0.6 * 0.02);
    }
  });

  test("measuring edges alone would have stretched it", () => {
    const quad = photographPage(menu, frame, {
      f: 1500,
      tilt: 0.6,
      turn: 0.2,
      distance: 1400,
    });
    const edges = flatSize(quad, 1920);
    assert.ok(Math.abs(edges.width / edges.height - 0.6) > 0.06);
  });

  test("tilted on one axis only, a phone's usual lens stands in for the unknown focal length", () => {
    // 0.75 × 1920 = 1440: the guess, against a true 1500.
    for (const pose of [
      { f: 1500, tilt: 0.6, turn: 0, distance: 1400 },
      { f: 1500, tilt: 0, turn: 0.3, distance: 1400 },
    ]) {
      const ratio = pageAspect(photographPage(menu, frame, pose), frame);
      assert.ok(ratio !== null);
      close(ratio, 0.6, 0.6 * 0.03);
    }
  });

  test("a page square to the camera keeps its edges' proportion", () => {
    const quad = photographPage(menu, frame, {
      f: 1500,
      tilt: 0,
      turn: 0,
      distance: 1400,
    });
    const ratio = pageAspect(quad, frame);
    assert.ok(ratio !== null);
    close(ratio, 0.6, 1e-6);
  });
});

describe("hull and corners", () => {
  test("the hull drops interior points", () => {
    const hull = convexHull([...square, { x: 5, y: 5 }, { x: 2, y: 7 }]);
    assert.equal(hull.length, 4);
    close(polygonArea(hull), 100);
  });

  test("the largest quad in a many-sided hull is the page's corners", () => {
    // A page whose corners have been nibbled: eight vertices, four real corners.
    const nibbled = convexHull([
      { x: 1, y: 0 },
      { x: 99, y: 0 },
      { x: 100, y: 1 },
      { x: 100, y: 149 },
      { x: 99, y: 150 },
      { x: 1, y: 150 },
      { x: 0, y: 149 },
      { x: 0, y: 1 },
    ]);
    const quad = largestQuadInHull(nibbled);
    assert.ok(quad !== null);
    assert.ok(polygonArea(quad) > 0.98 * 100 * 150);
  });

  test("Otsu splits two populations between them", () => {
    const values = [...new Array(500).fill(40), ...new Array(500).fill(210)];
    const t = otsuThreshold(values);
    assert.ok(t >= 40 && t < 210, `threshold ${t}`);
  });
});

// ---------------------------------------------------------------------------
// A synthetic angled menu: a pale page of dark text lines on a darker, noisy
// table, drawn through a known homography. The measurement the detector is
// held to — and the proxy for "reads better" when no model is reachable.
// ---------------------------------------------------------------------------

const W = 240;
const H = 320;
const PAGE = { width: 180, height: 300 };

/** Deterministic noise so a failure reproduces. */
const noise = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
};

const pageCorners: Quad = [
  { x: 0, y: 0 },
  { x: PAGE.width, y: 0 },
  { x: PAGE.width, y: PAGE.height },
  { x: 0, y: PAGE.height },
];

/** Text on the flat page: 16 lines, each a run of dark "words". */
const inkAt = (u: number, v: number): boolean => {
  if (u < 12 || u > PAGE.width - 12 || v < 14 || v > PAGE.height - 14)
    return false;
  const line = (v - 14) % 17;
  if (line > 4) return false;
  return (Math.floor(u / 9) + Math.floor((v - 14) / 17)) % 5 !== 0;
};

const renderScene = (corners: Quad, background = 70, paper = 225) => {
  const toPage = homography(corners, pageCorners);
  assert.ok(toPage !== null);
  const random = noise(7);
  const gray = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const { x: u, y: v } = applyHomography(toPage, {
        x: x + 0.5,
        y: y + 0.5,
      });
      const onPage = u >= 0 && u <= PAGE.width && v >= 0 && v <= PAGE.height;
      const base = onPage ? (inkAt(u, v) ? 40 : paper) : background;
      gray[y * W + x] = Math.min(
        255,
        Math.max(0, base + (random() - 0.5) * 30),
      );
    }
  }
  return gray;
};

const cornerError = (found: Quad, truth: Quad) =>
  Math.max(
    ...found.map((p, index) =>
      Math.hypot(
        p.x - (truth[index] as Point).x,
        p.y - (truth[index] as Point).y,
      ),
    ),
  );

/**
 * How cleanly the text sits in rows: the spread of per-row darkness. Level
 * lines give rows that are all ink or all paper (a large spread); slanted,
 * converging lines smear ink across every row (a small one).
 */
const rowContrast = (
  gray: ArrayLike<number>,
  width: number,
  box: { x0: number; x1: number; y0: number; y1: number },
) => {
  const means: number[] = [];
  for (let y = box.y0; y < box.y1; y += 1) {
    let sum = 0;
    for (let x = box.x0; x < box.x1; x += 1)
      sum += gray[y * width + x] as number;
    means.push(sum / (box.x1 - box.x0));
  }
  const mean = means.reduce((a, b) => a + b, 0) / means.length;
  return Math.sqrt(
    means.reduce((a, b) => a + (b - mean) ** 2, 0) / means.length,
  );
};

describe("detecting the page in a synthetic angled menu", () => {
  test("finds all four corners within 3 px at 240×320", () => {
    const found = detectPageQuad(renderScene(angled), W, H);
    assert.ok(found !== null, "no page found");
    const error = cornerError(found.quad, angled);
    assert.ok(error < 3, `corner error ${error.toFixed(2)} px`);
    assert.ok(found.confidence > 0.9, `confidence ${found.confidence}`);
  });

  test("finds a dark menu card on a pale table too", () => {
    const found = detectPageQuad(renderScene(angled, 210, 60), W, H);
    assert.ok(found !== null, "no page found");
    assert.ok(cornerError(found.quad, angled) < 3);
  });

  test("says nothing for a frame with no page in it", () => {
    const random = noise(3);
    const flat = Float32Array.from(
      { length: W * H },
      () => 120 + random() * 20,
    );
    assert.equal(detectPageQuad(flat, W, H), null);
  });

  test("says nothing for a page that fills the frame", () => {
    const full: Quad = [
      { x: -4, y: -4 },
      { x: W + 4, y: -4 },
      { x: W + 4, y: H + 4 },
      { x: -4, y: H + 4 },
    ];
    assert.equal(detectPageQuad(renderScene(full), W, H), null);
  });

  test("says nothing for two pages side by side (not one sheet)", () => {
    const random = noise(11);
    const gray = new Float32Array(W * H);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        // An L of paper: a blob whose hull it fills badly.
        const paper =
          (x > 20 && x < 90 && y > 20 && y < 300) ||
          (x >= 90 && x < 220 && y > 230 && y < 300);
        gray[y * W + x] = (paper ? 225 : 70) + (random() - 0.5) * 30;
      }
    }
    assert.equal(detectPageQuad(gray, W, H), null);
  });

  test("flattening it levels the lines of text", () => {
    const gray = renderScene(angled);
    const found = detectPageQuad(gray, W, H);
    assert.ok(found !== null);
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let index = 0; index < W * H; index += 1) {
      const value = gray[index] as number;
      rgba.set([value, value, value, 255], index * 4);
    }
    const size = flatSize(found.quad, 1920);
    const flat = warpPerspective(
      { data: rgba, width: W, height: H },
      found.quad,
      size,
    );
    assert.ok(flat !== null);
    const flatGray = Float32Array.from(
      { length: size.width * size.height },
      (_, index) => flat[index * 4] as number,
    );
    // The middle half of each, where the text is.
    const before = rowContrast(gray, W, {
      x0: 60,
      x1: 180,
      y0: 80,
      y1: 240,
    });
    const after = rowContrast(flatGray, size.width, {
      x0: Math.round(size.width * 0.25),
      x1: Math.round(size.width * 0.75),
      y0: Math.round(size.height * 0.25),
      y1: Math.round(size.height * 0.75),
    });
    // Measured: 10.0 before, 56.4 after (corner error 1.0 px) — about 5.6×.
    assert.ok(
      after > before * 3,
      `row contrast ${before.toFixed(1)} → ${after.toFixed(1)}`,
    );
  });
});
