// Replays the map's gestures against an API and says whether it meets its budgets (mapperf P4, L1).
//
//   node tools/map-perf.ts --api http://127.0.0.1:3381 --auth http://127.0.0.1:3382 [--check]
//                          [--scenario tools/map-perf.scenario.json] [--json run.json]
//
// For each city, viewport (phone 390×844, desktop 1440×900) and map zoom in the scenario it plays
// cold open → pan → zoom in → zoom out, keeping a client tile cache across the four as MapLibre
// does, so a gesture asks only for the tiles it has not got. Each gesture's tiles are the ones
// MapLibre 6 would request for a 512-px vector source with maxzoom PLACES_TILE_MAX_ZOOM (see
// `tileCover`), fired six at a time; then the In-view chain (`mapInView`, first page and the
// pages after it, sequentially, as the client does) and, on cold open, the towns
// (`mapTownPoints` over the viewer's place lists). Every gesture runs unfiltered and once per
// filter set in the scenario.
//
// It prints markdown tables: tiles per zoom, per city and zoom, gesture wall times, In view and
// towns, status classes (a 503 with `retry-after` is the L5 statement timeout, reported apart
// from every other 5xx), phone and desktop screen sizes from z13, and the verdicts: L1 on the
// unfiltered requests, FR-4 on the filtered tiles, FR-6 on phone screens from z13. `--check`
// exits 1 on any breach; `--json` writes every request.
//
// Token: `--token`, or MAP_PERF_TOKEN, or minted from the seeded account through `--auth`
// (better-auth's sign-in, then /api/auth/token). Better-auth checks the origin: it defaults to
// the stack's web port, which is the auth port minus 2 in both lanes (`bun run dev:ports`);
// `--origin` overrides.
//
// It only reads. Point it at a worktree stack, never production (mapperf L8).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  MAP_TILE_PX,
  PLACES_TILE_MAX_ZOOM,
  PLACES_TILE_PATH,
} from "../packages/contracts/src/map-tiles.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SCENARIO = join(HERE, "map-perf.scenario.json");

// ---- L1 budgets (plan.md § Rulings › L1) --------------------------------------------------------

export const BUDGET = {
  tileP95Ms: 150,
  tileMaxMs: 500,
  phoneGestureP95Ms: 300,
  inViewFirstP95Ms: 300,
  inViewLaterP95Ms: 150,
  townsP95Ms: 100,
  /** FR-4: a filtered tile's p95 at tile z3–12, and from z13; and never a 503. */
  filteredTileLowP95Ms: 800,
  filteredTileHighP95Ms: 300,
  /** FR-6: one phone screen's tiles from z13, gzipped. */
  phoneScreenGzKb: 250,
} as const;

/** FR-6's zooms: a tile from z13 carries every place in it. */
export const RAW_POINT_ZOOM = 13;

// ---- tile cover ---------------------------------------------------------------------------------

export type Tile = { z: number; x: number; y: number };
export type View = {
  lng: number;
  lat: number;
  zoom: number;
  width: number;
  height: number;
};

/** Web Mercator's latitude limit: the world is square. */
export const MAX_LAT = 85.051128779806;

/** lng/lat → world coordinates in [0, 1), x east, y south. */
export const project = (lng: number, lat: number): { x: number; y: number } => {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return {
    x: (lng + 180) / 360,
    y: (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2,
  };
};

/** World coordinates → lng/lat. */
export const unproject = (
  x: number,
  y: number,
): { lng: number; lat: number } => ({
  lng: x * 360 - 180,
  lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
});

/**
 * The tiles MapLibre 6 requests for a flat (pitch 0) view of a 512-px vector source
 * (`covering_tiles.ts`): the tile zoom is `floor(zoom)` (a vector source sets no `roundZoom`,
 * and the source's 512 equals the transform's 512, so no scale shift), clamped to the source's
 * [minzoom, maxzoom]; every tile whose square overlaps the viewport. A tile that only touches the
 * viewport's edge is left out (MapLibre's frustum test can count it; it differs only on an exact
 * pixel alignment). Sorted nearest the centre first, as MapLibre fires them.
 *
 * Wrapping (renderWorldCopies): when the viewport runs past the antimeridian, or is wider than
 * the world at z0–z2, MapLibre draws wrapped copies of the same canonical tile. The request is the
 * canonical tile's URL, so this returns each canonical tile once; MapLibre may fetch a wrapped
 * copy again while the first is still in flight, and the browser's HTTP cache (the tile route's
 * `private, max-age=60`) usually answers it, so the harness does not count it.
 */
export const tileCover = (
  view: View,
  opts: { maxzoom?: number; minzoom?: number; tileSize?: number } = {},
): Tile[] => {
  const maxzoom = opts.maxzoom ?? PLACES_TILE_MAX_ZOOM;
  const minzoom = opts.minzoom ?? 0;
  const tileSize = opts.tileSize ?? MAP_TILE_PX;
  const z = Math.max(minzoom, Math.min(maxzoom, Math.floor(view.zoom)));
  const world = tileSize * 2 ** view.zoom; // CSS px across the world at this map zoom
  const c = project(view.lng, view.lat);
  const halfW = view.width / 2 / world;
  const halfH = view.height / 2 / world;
  const n = 2 ** z;
  const x0 = Math.floor((c.x - halfW) * n);
  const x1 = Math.ceil((c.x + halfW) * n) - 1;
  const y0 = Math.max(0, Math.floor((c.y - halfH) * n));
  const y1 = Math.min(n - 1, Math.ceil((c.y + halfH) * n) - 1);
  const seen = new Map<string, { tile: Tile; d: number }>();
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const cx = (x + 0.5) / n - c.x;
      const cy = (y + 0.5) / n - c.y;
      const d = cx * cx + cy * cy;
      const tile = { z, x: ((x % n) + n) % n, y };
      const key = tileKey(tile);
      const prev = seen.get(key);
      if (prev === undefined || d < prev.d) seen.set(key, { tile, d });
    }
  }
  return [...seen.values()]
    .sort((a, b) => a.d - b.d || a.tile.x - b.tile.x || a.tile.y - b.tile.y)
    .map((s) => s.tile);
};

export const tileKey = (t: Tile): string => `${t.z}/${t.x}/${t.y}`;

/** The view's bounding box, as `mapInView` takes it. West/east may cross ±180 unwrapped. */
export const viewBounds = (
  view: View,
): { west: number; south: number; east: number; north: number } => {
  const world = MAP_TILE_PX * 2 ** view.zoom;
  const c = project(view.lng, view.lat);
  const halfW = view.width / 2 / world;
  const halfH = view.height / 2 / world;
  const nw = unproject(c.x - halfW, Math.max(0, c.y - halfH));
  const se = unproject(c.x + halfW, Math.min(1, c.y + halfH));
  const clampLng = (lng: number) => Math.max(-180, Math.min(180, lng));
  return {
    west: clampLng(nw.lng),
    south: se.lat,
    east: clampLng(se.lng),
    north: nw.lat,
  };
};

/** The view moved `px` CSS px east at its own zoom. */
export const panEast = (view: View, px: number): View => {
  const c = project(view.lng, view.lat);
  const world = MAP_TILE_PX * 2 ** view.zoom;
  const p = unproject(c.x + px / world, c.y);
  let lng = p.lng;
  if (lng > 180) lng -= 360;
  return { ...view, lng, lat: p.lat };
};

// ---- gestures -----------------------------------------------------------------------------------

export const GESTURES = ["cold open", "pan", "zoom in", "zoom out"] as const;
export type GestureName = (typeof GESTURES)[number];

/** The four views of one sequence: cold open at `zoom`, pan, zoom in one level, back out. */
export const gestureViews = (
  start: View,
  panPx: number,
): { gesture: GestureName; view: View }[] => {
  const panned = panEast(start, panPx);
  return [
    { gesture: "cold open", view: start },
    { gesture: "pan", view: panned },
    { gesture: "zoom in", view: { ...panned, zoom: start.zoom + 1 } },
    { gesture: "zoom out", view: panned },
  ];
};

/**
 * The tiles each gesture of a sequence requests, given MapLibre's tile cache: a tile already
 * fetched in this sequence is not fetched again.
 */
export const gestureTiles = (
  views: { gesture: GestureName; view: View }[],
): { gesture: GestureName; view: View; tiles: Tile[] }[] => {
  const cache = new Set<string>();
  return views.map(({ gesture, view }) => {
    const tiles = tileCover(view).filter((t) => !cache.has(tileKey(t)));
    for (const t of tiles) cache.add(tileKey(t));
    return { gesture, view, tiles };
  });
};

// ---- stats --------------------------------------------------------------------------------------

/** Nearest-rank percentile; NaN for no samples. */
export const percentile = (values: readonly number[], p: number): number => {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1] ?? Number.NaN;
};

export type Stat = {
  n: number;
  p50: number;
  p95: number;
  max: number;
  bytes: number;
};
export const stat = (rows: readonly { ms: number; bytes?: number }[]): Stat => {
  const ms = rows.map((r) => r.ms);
  return {
    n: rows.length,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    max: ms.length === 0 ? Number.NaN : Math.max(...ms),
    bytes: rows.reduce((s, r) => s + (r.bytes ?? 0), 0),
  };
};

// ---- status classes -----------------------------------------------------------------------------

/**
 * `ok` 2xx; `timeout503` a 503 carrying `retry-after` (the tile route's statement timeout, L5);
 * `5xx` any other 5xx, the 503 without `retry-after` included; `4xx`; `network` no answer or the
 * request timeout; `gqlError` a GraphQL `errors` array; `actorError` a typed error result.
 */
export type StatusClass =
  | "ok"
  | "timeout503"
  | "5xx"
  | "4xx"
  | "network"
  | "gqlError"
  | "actorError";

export const classifyHttp = (
  status: number,
  retryAfter: string | null,
): StatusClass => {
  if (status >= 200 && status < 300) return "ok";
  if (status === 503 && retryAfter !== null && retryAfter !== "")
    return "timeout503";
  if (status >= 500) return "5xx";
  return "4xx";
};

// ---- records and the report ---------------------------------------------------------------------

export type Kind = "tile" | "inViewFirst" | "inViewLater" | "towns";
export type RequestRecord = {
  kind: Kind;
  city: string;
  viewport: string;
  zoom: number;
  gesture: GestureName;
  filter: string;
  ms: number;
  bytes: number;
  /** A tile body's size gzipped (level 6), the wire size behind a compressing proxy. */
  gzBytes?: number;
  status: number;
  cls: StatusClass;
  tile?: string;
  /**
   * A tile's first request in this run (its URL, filter included, not asked before). The
   * actors hold no tile cache, but a repeat, or a neighbouring city's tile at a low zoom, finds
   * Postgres's buffers and the OS page cache warm. A first read is cold only when the run starts on
   * a freshly restarted stack.
   */
  firstRead?: boolean;
  detail?: string;
};
export type GestureRecord = {
  city: string;
  viewport: string;
  zoom: number;
  gesture: GestureName;
  filter: string;
  tiles: number;
  ms: number;
};

export const UNFILTERED = "unfiltered";

/**
 * One budget's outcome. `info` marks a row reported against a budget it is not held to (F-37:
 * a category-list filter's tiles, FR-8): it reads "info", and only a 503 fails it.
 */
export type Verdict = {
  budget: string;
  ok: boolean;
  detail: string;
  info?: boolean;
};

/**
 * F-37: the filter sets FR-4 budgets, the kind chips (`kinds` and nothing else). A category
 * list, or any other filter, is known and unbudgeted (FR-8): its tiles are reported as info.
 */
export const kindChipFilters = (
  filters: Scenario["filters"],
): ReadonlySet<string> =>
  new Set(
    filters
      .filter(
        (f) =>
          (f.kinds?.length ?? 0) > 0 &&
          (f.categories?.length ?? 0) === 0 &&
          f.minRating === undefined &&
          f.visitStatus === undefined &&
          (f.tierListIds?.length ?? 0) === 0,
      )
      .map((f) => f.name),
  );

const fmt = (v: number) => (Number.isNaN(v) ? "–" : Math.round(v).toString());
const kb = (b: number) => (b / 1024).toFixed(0);

const groupBy = <T>(
  rows: readonly T[],
  key: (r: T) => string,
): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list === undefined) m.set(k, [r]);
    else list.push(r);
  }
  return m;
};

const tileZoomOf = (r: RequestRecord) => Number((r.tile ?? "").split("/")[0]);

/**
 * A run's verdicts: L1 on the unfiltered requests, FR-4 on the kind chips' tiles (`chipFilters`,
 * from {@link kindChipFilters}; every other filter's tiles as info, F-37), FR-6 on each
 * unfiltered phone screen from z13.
 */
export const verdicts = (
  records: readonly RequestRecord[],
  gestures: readonly GestureRecord[],
  chipFilters: ReadonlySet<string> = new Set(),
): Verdict[] => {
  const out: Verdict[] = [];
  const un = records.filter((r) => r.filter === UNFILTERED);
  const tiles = un.filter((r) => r.kind === "tile");
  for (const [k, rows] of [
    ...groupBy(tiles, (r) => `${r.city} z${tileZoomOf(r)}`),
  ].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }))) {
    const s = stat(rows);
    out.push({
      budget: `tile p95 ≤ ${BUDGET.tileP95Ms} ms, max ≤ ${BUDGET.tileMaxMs} ms · ${k}`,
      ok: s.p95 <= BUDGET.tileP95Ms && s.max <= BUDGET.tileMaxMs,
      detail: `n ${s.n}, p95 ${fmt(s.p95)}, max ${fmt(s.max)}`,
    });
  }
  const phone = gestures.filter(
    (g) => g.filter === UNFILTERED && g.viewport === "phone" && g.tiles > 0,
  );
  const ps = stat(phone);
  out.push({
    budget: `phone gesture's tiles p95 ≤ ${BUDGET.phoneGestureP95Ms} ms`,
    ok: ps.n > 0 && ps.p95 <= BUDGET.phoneGestureP95Ms,
    detail: `n ${ps.n}, p95 ${fmt(ps.p95)}, max ${fmt(ps.max)}`,
  });
  const checks: [Kind, number, string][] = [
    ["inViewFirst", BUDGET.inViewFirstP95Ms, "In view first page"],
    ["inViewLater", BUDGET.inViewLaterP95Ms, "In view later pages"],
    ["towns", BUDGET.townsP95Ms, "towns"],
  ];
  for (const [kind, limit, label] of checks) {
    const rows = un.filter((r) => r.kind === kind);
    const s = stat(rows);
    out.push({
      budget: `${label} p95 ≤ ${limit} ms`,
      ok: s.n === 0 ? kind === "inViewLater" : s.p95 <= limit,
      detail:
        s.n === 0
          ? kind === "towns"
            ? "not measured: the account has no place lists"
            : "no requests"
          : `n ${s.n}, p95 ${fmt(s.p95)}, max ${fmt(s.max)}`,
    });
  }
  const bad = un.filter((r) => r.cls !== "ok" && r.cls !== "4xx");
  const four = un.filter((r) => r.cls === "4xx");
  const byCls = [...groupBy(bad, (r) => r.cls)]
    .map(([c, rs]) => `${c} ${rs.length}`)
    .join(", ");
  out.push({
    budget: "zero 5xx, timeouts or errors (unfiltered)",
    ok: bad.length === 0 && four.length === 0,
    detail:
      bad.length + four.length === 0
        ? "none"
        : [byCls, four.length > 0 ? `4xx ${four.length}` : ""]
            .filter(Boolean)
            .join(", "),
  });
  // FR-4: filtered tiles, per filter set, city and tile zoom.
  const filtered = records.filter(
    (r) => r.filter !== UNFILTERED && r.kind === "tile",
  );
  for (const [k, rows] of [
    ...groupBy(filtered, (r) => `${r.filter} · ${r.city} z${tileZoomOf(r)}`),
  ].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }))) {
    const z = tileZoomOf(rows[0] as RequestRecord);
    const limit =
      z >= RAW_POINT_ZOOM
        ? BUDGET.filteredTileHighP95Ms
        : BUDGET.filteredTileLowP95Ms;
    const s = stat(rows);
    const t503 = rows.filter((r) => r.cls === "timeout503").length;
    const detail = `n ${s.n}, p95 ${fmt(s.p95)}, max ${fmt(s.max)}${t503 > 0 ? `, 503 ${t503}` : ""}`;
    if (chipFilters.has((rows[0] as RequestRecord).filter)) {
      out.push({
        budget: `FR-4 filtered tile p95 ≤ ${limit} ms, no 503 · ${k}`,
        ok: s.p95 <= limit && t503 === 0,
        detail,
      });
    } else {
      // F-37: not a kind chip, so unbudgeted (FR-8); FR-4's "never a 503" still holds.
      out.push({
        budget: `FR-4 info (unbudgeted, FR-8), no 503 · ${k}`,
        ok: t503 === 0,
        detail,
        info: true,
      });
    }
  }
  // FR-6: a phone screen from z13 (its cold open's tiles), gzipped.
  for (const s of screenSizes(records).filter(
    (s) => s.viewport === "phone" && s.filter === UNFILTERED,
  )) {
    out.push({
      budget: `FR-6 phone screen ≤ ${BUDGET.phoneScreenGzKb} KB gzipped · ${s.city} z${s.zoom}`,
      ok: s.gzBytes / 1024 <= BUDGET.phoneScreenGzKb,
      detail: `${s.tiles} tiles, ${kb(s.gzBytes)} KB gzipped (${kb(s.bytes)} KB raw)`,
    });
  }
  return out;
};

export type ScreenSize = {
  filter: string;
  city: string;
  viewport: string;
  zoom: number;
  tiles: number;
  bytes: number;
  gzBytes: number;
};

/**
 * One screen's tile weight from z13 (FR-6): the tiles a cold open fetches, raw and gzipped.
 */
export const screenSizes = (
  records: readonly RequestRecord[],
): ScreenSize[] => {
  const rows = records.filter(
    (r) =>
      r.kind === "tile" &&
      r.gesture === "cold open" &&
      r.cls === "ok" &&
      tileZoomOf(r) >= RAW_POINT_ZOOM,
  );
  return [
    ...groupBy(
      rows,
      (r) => `${r.filter}|${r.city}|${r.viewport}|${tileZoomOf(r)}`,
    ),
  ].map(([, rs]) => {
    const r = rs[0] as RequestRecord;
    return {
      filter: r.filter,
      city: r.city,
      viewport: r.viewport,
      zoom: tileZoomOf(r),
      tiles: rs.length,
      bytes: rs.reduce((s, x) => s + x.bytes, 0),
      gzBytes: rs.reduce((s, x) => s + (x.gzBytes ?? x.bytes), 0),
    };
  });
};

const table = (head: string[], rows: string[][]): string =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map((_, i) => (i === 0 ? "---" : "---:")).join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");

const clsCounts = (rows: readonly RequestRecord[]) => {
  const c = (k: StatusClass) => rows.filter((r) => r.cls === k).length;
  return [
    c("timeout503"),
    c("5xx") + c("network"),
    c("4xx") + c("gqlError") + c("actorError"),
  ];
};

/** The run as markdown: the tables docs/architecture/map-performance.md carries. */
export const renderReport = (
  records: readonly RequestRecord[],
  gestures: readonly GestureRecord[],
  filters: readonly string[],
  chipFilters: ReadonlySet<string> = new Set(),
): string => {
  const parts: string[] = [];
  for (const filter of filters) {
    const rs = records.filter((r) => r.filter === filter);
    const gs = gestures.filter((g) => g.filter === filter);
    const budgeted = filter === UNFILTERED;
    parts.push(
      `### ${
        budgeted
          ? "Unfiltered (budgeted)"
          : chipFilters.has(filter)
            ? `Filtered: ${filter} (tiles budgeted by FR-4)`
            : `Filtered: ${filter} (reported only: unbudgeted, FR-8)`
      }`,
    );

    const tiles = rs.filter((r) => r.kind === "tile");
    const split = (rows: RequestRecord[]) => {
      const s = stat(rows);
      return s.n === 0
        ? ["0", "–", "–", "–"]
        : [String(s.n), fmt(s.p50), fmt(s.p95), fmt(s.max)];
    };
    parts.push(
      "Tiles by tile zoom, first read in this run vs repeat (a repeat finds Postgres's pages warm):",
      table(
        [
          "tile z",
          "first reads",
          "p50",
          "p95",
          "max",
          "repeats",
          "p50",
          "p95",
          "max",
        ],
        [...groupBy(tiles, (r) => String(tileZoomOf(r)))]
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([z, rows]) => [
            z,
            ...split(rows.filter((r) => r.firstRead === true)),
            ...split(rows.filter((r) => r.firstRead !== true)),
          ]),
      ),
    );
    parts.push(
      "Tiles by tile zoom (all cities, both viewports):",
      table(
        [
          "tile z",
          "requests",
          "KB",
          "p50 ms",
          "p95 ms",
          "max ms",
          "503 retry-after",
          "other 5xx",
          "4xx/err",
        ],
        [...groupBy(tiles, (r) => String(tileZoomOf(r)))]
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([z, rows]) => {
            const s = stat(rows);
            return [
              z,
              String(s.n),
              kb(s.bytes),
              fmt(s.p50),
              fmt(s.p95),
              fmt(s.max),
              ...clsCounts(rows).map(String),
            ];
          }),
      ),
    );
    const cities = [...new Set(tiles.map((r) => r.city))];
    parts.push(
      "Tile p95 / max ms by city and tile zoom:",
      table(
        ["tile z", ...cities],
        [...groupBy(tiles, (r) => String(tileZoomOf(r)))]
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([z, rows]) => [
            z,
            ...cities.map((c) => {
              const s = stat(rows.filter((r) => r.city === c));
              return s.n === 0 ? "–" : `${fmt(s.p95)} / ${fmt(s.max)}`;
            }),
          ]),
      ),
    );
    parts.push(
      "Gestures: wall time until every tile of the gesture answered, six at a time (gestures with tiles):",
      table(
        [
          "viewport",
          "gesture",
          "gestures",
          "tiles each (mean)",
          "p50 ms",
          "p95 ms",
          "max ms",
        ],
        [...groupBy(gs, (g) => `${g.viewport}\u0000${g.gesture}`)].map(
          ([k, rows]) => {
            const [vp, g] = k.split("\u0000");
            const with_ = rows.filter((r) => r.tiles > 0);
            const s = stat(with_);
            const mean = rows.reduce((t, r) => t + r.tiles, 0) / rows.length;
            return [
              vp ?? "",
              g ?? "",
              String(s.n),
              mean.toFixed(1),
              fmt(s.p50),
              fmt(s.p95),
              fmt(s.max),
            ];
          },
        ),
      ),
    );
    const lists: [Kind, string][] = [
      ["inViewFirst", "In view, first page"],
      ["inViewLater", "In view, later pages"],
      ["towns", "towns"],
    ];
    parts.push(
      "In view and towns:",
      table(
        [
          "request",
          "requests",
          "KB",
          "p50 ms",
          "p95 ms",
          "max ms",
          "503 retry-after",
          "other 5xx",
          "4xx/err",
        ],
        lists.map(([kind, label]) => {
          const rows = rs.filter((r) => r.kind === kind);
          const s = stat(rows);
          return [
            label,
            String(s.n),
            kb(s.bytes),
            fmt(s.p50),
            fmt(s.p95),
            fmt(s.max),
            ...clsCounts(rows).map(String),
          ];
        }),
      ),
    );
    const errs = rs.filter((r) => r.cls !== "ok");
    if (errs.length > 0) {
      parts.push(
        "Failures (first 10 of each kind and class):",
        [...groupBy(errs, (r) => `${r.kind} ${r.cls}`)]
          .flatMap(([k, rows]) =>
            rows
              .slice(0, 10)
              .map(
                (r) =>
                  `- ${k} · ${r.city} ${r.viewport} z${r.zoom} ${r.gesture}${r.tile ? ` · ${r.tile}` : ""} · ${r.status} · ${fmt(r.ms)} ms${r.detail ? ` · ${r.detail}` : ""}`,
              ),
          )
          .join("\n"),
      );
    }
  }
  const screens = screenSizes(records);
  if (screens.length > 0) {
    parts.push(
      "### Screen size from z13 (a cold open's tiles; gzipped is the wire size behind compression)",
      table(
        [
          "filter",
          "city",
          "viewport",
          "tile z",
          "tiles",
          "KB raw",
          "KB gzipped",
        ],
        screens.map((s) => [
          s.filter,
          s.city,
          s.viewport,
          String(s.zoom),
          String(s.tiles),
          kb(s.bytes),
          kb(s.gzBytes),
        ]),
      ),
    );
  }
  const v = verdicts(records, gestures, chipFilters);
  parts.push(
    "### Verdicts (L1, FR-4, FR-6)",
    table(
      ["budget", "", "measured"],
      v.map((x) => [
        x.budget,
        !x.ok ? "**FAIL**" : x.info ? "info" : "pass",
        x.detail,
      ]),
    ),
  );
  return parts.join("\n\n");
};

// ---- network ------------------------------------------------------------------------------------

export type Scenario = {
  viewports: Record<string, { width: number; height: number }>;
  cities: { name: string; lng: number; lat: number }[];
  zooms: number[];
  panPx: number;
  concurrency: number;
  inViewPageSize: number;
  inViewMaxPages: number;
  requestTimeoutMs: number;
  filters: {
    name: string;
    categories?: string[];
    /** FR-8 kind chips (`MAP_KINDS`): tiles' `kinds=`, In view's `kinds`. */
    kinds?: string[];
    minRating?: number;
    visitStatus?: "visited" | "unvisited";
    tierListIds?: string[];
  }[];
};

type FilterSet = Scenario["filters"][number];

/** The tile route's query string, as the client builds it (`maplibre/tiles.ts`). */
export const tileQuery = (f: FilterSet | null): string => {
  if (f === null) return "";
  const p = new URLSearchParams();
  const categories = [...(f.categories ?? [])].sort();
  if (categories.length > 0) p.set("categories", categories.join(","));
  const kinds = [...(f.kinds ?? [])].sort();
  if (kinds.length > 0) p.set("kinds", kinds.join(","));
  if (f.minRating !== undefined) p.set("minRating", String(f.minRating));
  const lists = [...(f.tierListIds ?? [])].sort();
  if (lists.length > 0) p.set("tierListIds", lists.join(","));
  if (f.visitStatus !== undefined) p.set("visitStatus", f.visitStatus);
  const s = p.toString();
  return s === "" ? "" : `?${s}`;
};

/** The client's `MapInView` document (`components/map/queries.ts`), selection for selection. */
export const IN_VIEW_QUERY = `query MapInView($bounds: MapBoundsInput!, $categories: [String!], $kinds: [String!], $minRating: Float, $tierListIds: [ID!], $visitStatus: VisitStatusFilter, $first: Int, $after: String) {
  mapInView(bounds: $bounds, categories: $categories, kinds: $kinds, minRating: $minRating, tierListIds: $tierListIds, visitStatus: $visitStatus, first: $first, after: $after) {
    __typename
    ... on MapInViewConnection {
      totalCount
      pageInfo { hasNextPage endCursor }
      edges { node { __typename id name categories primaryCategory rating confidence isVerified reviewStatus ratingCount myBand photo { url } location { lng lat } } }
    }
    ... on ActorError { code reason message }
  }
}`;

export const TOWNS_QUERY = `query MapTownPoints($tierListIds: [ID!]!) {
  mapTownPoints(tierListIds: $tierListIds) {
    __typename
    ... on MapTownPointConnection { edges { node { placeId lng lat town primaryCategory categories } } }
    ... on ActorError { code reason message }
  }
}`;

const LISTS_QUERY = `query MapPerfLists($after: String) {
  myTierLists(first: 100, section: MINE, after: $after) {
    __typename
    ... on TierListConnection { pageInfo { hasNextPage endCursor } edges { node { id listType } } }
    ... on ActorError { code reason message }
  }
}`;

type Timed = {
  ms: number;
  bytes: number;
  gzBytes?: number;
  status: number;
  cls: StatusClass;
  detail?: string;
  body?: unknown;
};

const timedFetch = async (
  url: string,
  init: RequestInit,
  timeoutMs: number,
  parse: "bytes" | "json",
): Promise<Timed> => {
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    const ms = performance.now() - t0;
    const cls = classifyHttp(res.status, res.headers.get("retry-after"));
    const out: Timed = { ms, bytes: buf.byteLength, status: res.status, cls };
    if (parse === "bytes" && cls === "ok")
      out.gzBytes = gzipSync(buf).byteLength;
    if (cls !== "ok")
      out.detail = new TextDecoder()
        .decode(buf.slice(0, 160))
        .replace(/\s+/g, " ");
    if (parse === "json" && cls === "ok") {
      const body = JSON.parse(new TextDecoder().decode(buf)) as {
        errors?: { message: string }[];
      };
      out.body = body;
      if (Array.isArray(body.errors) && body.errors.length > 0) {
        out.cls = "gqlError";
        out.detail = body.errors
          .map((e) => e.message)
          .join("; ")
          .slice(0, 160);
      }
    }
    return out;
  } catch (error) {
    return {
      ms: performance.now() - t0,
      bytes: 0,
      status: 0,
      cls: "network",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
};

/** Runs `jobs` with at most `limit` in flight; resolves when all are done. */
export const pool = async <T>(
  limit: number,
  jobs: (() => Promise<T>)[],
): Promise<T[]> => {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      const job = jobs[i];
      if (job !== undefined) out[i] = await job();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, jobs.length) }, worker),
  );
  return out;
};

export const mintToken = async (
  auth: string,
  origin: string,
  email: string,
  password: string,
) => {
  const signIn = await fetch(`${auth}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, password }),
  });
  if (!signIn.ok) {
    throw new Error(
      `sign-in at ${auth} answered ${signIn.status}: ${(await signIn.text()).slice(0, 200)} (origin ${origin}; --origin sets it)`,
    );
  }
  const cookie = signIn.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const res = await fetch(`${auth}/api/auth/token`, {
    headers: { cookie, origin },
  });
  const body = (await res.json()) as { token?: string };
  if (!res.ok || typeof body.token !== "string") {
    throw new Error(
      `/api/auth/token answered ${res.status}: ${JSON.stringify(body).slice(0, 200)}`,
    );
  }
  return body.token;
};

type GqlBody = {
  data?: Record<string, { __typename?: string; [k: string]: unknown }>;
};

const gqlResult = (t: Timed, field: string, okType: string): Timed => {
  if (t.cls !== "ok") return t;
  const r = (t.body as GqlBody | undefined)?.data?.[field];
  if (r?.__typename !== okType) {
    return { ...t, cls: "actorError", detail: JSON.stringify(r).slice(0, 160) };
  }
  return t;
};

export type RunOptions = {
  api: string;
  token: string;
  /** Mints a fresh token; absent (a `--token` run), the token must outlive the run. */
  refresh?: () => Promise<string>;
  scenario: Scenario;
  log?: (line: string) => void;
};

/** A JWT's `exp`, in epoch seconds; null when it is not a JWT with one. */
export const jwtExpiry = (token: string): number | null => {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
};

/**
 * Better-auth's tokens live 15 minutes and a run takes longer, so a token is re-minted when less
 * than this many seconds of it remain, between gestures (never inside one, which it would time).
 */
export const TOKEN_MARGIN_S = 300;

export const run = async (opts: RunOptions) => {
  const { api, scenario: sc } = opts;
  const log = opts.log ?? (() => {});
  const records: RequestRecord[] = [];
  const requested = new Set<string>();
  const gestures: GestureRecord[] = [];
  let token = opts.token;
  const auth = { authorization: `Bearer ${token}` };
  const freshToken = async () => {
    const exp = jwtExpiry(token);
    if (opts.refresh === undefined || exp === null) return;
    if (exp - Date.now() / 1000 > TOKEN_MARGIN_S) return;
    token = await opts.refresh();
    auth.authorization = `Bearer ${token}`;
    log("token re-minted");
  };
  const gql = (query: string, variables: unknown) =>
    timedFetch(
      `${api}/graphql`,
      {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
      },
      sc.requestTimeoutMs,
      "json",
    );

  // The viewer's place lists, for the towns.
  const placeLists: string[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const t = await gql(LISTS_QUERY, { after });
    const conn = (t.body as GqlBody | undefined)?.data?.myTierLists as
      | {
          edges?: { node: { id: string; listType: string } }[];
          pageInfo?: { hasNextPage: boolean; endCursor: string };
        }
      | undefined;
    if (t.cls !== "ok" || conn?.edges === undefined) {
      throw new Error(
        `myTierLists failed: ${t.status} ${t.detail ?? JSON.stringify(t.body).slice(0, 200)}`,
      );
    }
    for (const e of conn.edges)
      if (e.node.listType === "place") placeLists.push(e.node.id);
    if (conn.pageInfo?.hasNextPage !== true) break;
    after = conn.pageInfo.endCursor;
  }
  const townLists = placeLists.slice(0, 50);
  log(
    `towns: ${townLists.length} place list(s)${townLists.length === 0 ? " — towns not measured" : ""}`,
  );

  const sets: { name: string; f: FilterSet | null }[] = [
    { name: UNFILTERED, f: null },
    ...sc.filters.map((f) => ({ name: f.name, f })),
  ];
  for (const { name: filter, f } of sets) {
    const q = tileQuery(f);
    const vars = {
      categories: f?.categories ?? null,
      kinds: f?.kinds ?? null,
      minRating: f?.minRating ?? null,
      tierListIds: f?.tierListIds ?? null,
      visitStatus: f?.visitStatus?.toUpperCase() ?? null,
    };
    for (const city of sc.cities) {
      for (const [viewport, size] of Object.entries(sc.viewports)) {
        for (const zoom of sc.zooms) {
          const start: View = { lng: city.lng, lat: city.lat, zoom, ...size };
          const seq = gestureTiles(gestureViews(start, sc.panPx));
          const firstSeq = records.length;
          for (const { gesture, view, tiles } of seq) {
            await freshToken();
            const base = { city: city.name, viewport, zoom, gesture, filter };
            const t0 = performance.now();
            const answered = await pool(
              sc.concurrency,
              tiles.map((t) => async () => {
                const r = await timedFetch(
                  `${api}${PLACES_TILE_PATH}/${tileKey(t)}.mvt${q}`,
                  { headers: auth },
                  sc.requestTimeoutMs,
                  "bytes",
                );
                return { r, t };
              }),
            );
            const gestureMs = performance.now() - t0;
            for (const { r, t } of answered) {
              const url = `${tileKey(t)}${q}`;
              const firstRead = !requested.has(url);
              requested.add(url);
              records.push({
                ...base,
                kind: "tile",
                tile: tileKey(t),
                firstRead,
                ms: r.ms,
                bytes: r.bytes,
                gzBytes: r.gzBytes,
                status: r.status,
                cls: r.cls,
                detail: r.detail,
              });
            }
            gestures.push({
              ...base,
              tiles: tiles.length,
              ms: tiles.length === 0 ? 0 : gestureMs,
            });

            // The In-view chain for the settled box: first page, then the rest in order.
            let cursor: string | null = null;
            for (let page = 0; page < sc.inViewMaxPages; page++) {
              const t = gqlResult(
                await gql(IN_VIEW_QUERY, {
                  ...vars,
                  bounds: viewBounds(view),
                  first: sc.inViewPageSize,
                  after: cursor,
                }),
                "mapInView",
                "MapInViewConnection",
              );
              records.push({
                ...base,
                kind: page === 0 ? "inViewFirst" : "inViewLater",
                ms: t.ms,
                bytes: t.bytes,
                status: t.status,
                cls: t.cls,
                detail: t.detail,
              });
              const info = (
                (t.body as GqlBody | undefined)?.data?.mapInView as
                  | { pageInfo?: { hasNextPage: boolean; endCursor: string } }
                  | undefined
              )?.pageInfo;
              if (t.cls !== "ok" || info?.hasNextPage !== true) break;
              cursor = info.endCursor;
            }
            if (gesture === "cold open" && townLists.length > 0) {
              const t = gqlResult(
                await gql(TOWNS_QUERY, { tierListIds: townLists }),
                "mapTownPoints",
                "MapTownPointConnection",
              );
              records.push({
                ...base,
                kind: "towns",
                ms: t.ms,
                bytes: t.bytes,
                status: t.status,
                cls: t.cls,
                detail: t.detail,
              });
            }
          }
          // A 401 means the token lapsed or was refused: every number after it would be void.
          const refused = records.slice(firstSeq).find((r) => r.status === 401);
          if (refused !== undefined) {
            throw new Error(
              `401 at ${refused.kind} ${refused.city} ${refused.viewport} z${refused.zoom} ${refused.gesture}: ${refused.detail ?? ""} — the run stops here rather than report void numbers`,
            );
          }
          const last = gestures.slice(-4);
          log(
            `${filter} · ${city.name} · ${viewport} · z${zoom}: ${last.map((g) => `${g.gesture} ${g.tiles}t ${Math.round(g.ms)}ms`).join(", ")}`,
          );
        }
      }
    }
  }
  return { records, gestures, filters: sets.map((s) => s.name) };
};

// ---- CLI ----------------------------------------------------------------------------------------

export type Args = {
  api: string;
  auth: string | null;
  origin: string | null;
  token: string | null;
  email: string;
  password: string;
  scenario: string;
  check: boolean;
  json: string | null;
  label: string | null;
  cities: string[] | null;
  viewports: string[] | null;
  zooms: number[] | null;
  noFilters: boolean;
};

export const HELP = `map-perf — replay the map's gestures against an API and check the L1 budgets

  node tools/map-perf.ts --api <url> (--auth <url> | --token <jwt>) [options]

  --api <url>         the GraphQL API's origin, e.g. http://127.0.0.1:3381 (bun run dev:ports)
  --auth <url>        the actor host's origin, to mint a token from the seeded account
  --origin <url>      the origin better-auth trusts (default: the auth port minus 2, the web port)
  --token <jwt>       a bearer token instead (or MAP_PERF_TOKEN)
  --email/--password  the account (default test@test.com / 123456789, the seed)
  --scenario <file>   default tools/map-perf.scenario.json
  --cities a,b        only these cities;  --viewports phone,desktop;  --zooms 12,14
  --no-filters        skip the filtered replays
  --label <text>      what this run measured (tree, data), printed with the report
  --check             exit 1 when an L1 budget is breached
  --json <file>       write every request and gesture to <file>
  --help
`;

export const parseArgs = (
  argv: string[],
  env: Record<string, string | undefined> = {},
): Args | string => {
  const a: Args = {
    api: "",
    auth: null,
    origin: null,
    token: env.MAP_PERF_TOKEN ?? null,
    email: "test@test.com",
    password: "123456789",
    scenario: DEFAULT_SCENARIO,
    check: false,
    json: null,
    label: null,
    cities: null,
    viewports: null,
    zooms: null,
    noFilters: false,
  };
  const list = (v: string) =>
    v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${k} needs a value`);
      return x;
    };
    try {
      switch (k) {
        case "--help":
        case "-h":
          return HELP;
        case "--api":
          a.api = v().replace(/\/$/, "");
          break;
        case "--auth":
          a.auth = v().replace(/\/$/, "");
          break;
        case "--origin":
          a.origin = v();
          break;
        case "--token":
          a.token = v();
          break;
        case "--email":
          a.email = v();
          break;
        case "--password":
          a.password = v();
          break;
        case "--scenario":
          a.scenario = v();
          break;
        case "--check":
          a.check = true;
          break;
        case "--json":
          a.json = v();
          break;
        case "--label":
          a.label = v();
          break;
        case "--cities":
          a.cities = list(v());
          break;
        case "--viewports":
          a.viewports = list(v());
          break;
        case "--zooms":
          a.zooms = list(v()).map(Number);
          break;
        case "--no-filters":
          a.noFilters = true;
          break;
        default:
          return `unknown argument ${k}\n\n${HELP}`;
      }
    } catch (e) {
      return (e as Error).message;
    }
  }
  if (a.api === "") return `--api is required\n\n${HELP}`;
  if (a.token === null && a.auth === null)
    return `give --auth (to mint a token) or --token\n\n${HELP}`;
  if (a.zooms?.some((z) => !Number.isFinite(z))) return "--zooms takes numbers";
  return a;
};

/** The auth origin's web-port sibling: both lanes put the web port two below the actor host. */
export const defaultOrigin = (auth: string): string => {
  const u = new URL(auth);
  const port = Number(u.port || (u.protocol === "https:" ? 443 : 80));
  return `http://localhost:${port - 2}`;
};

export const applyArgs = (sc: Scenario, a: Args): Scenario => ({
  ...sc,
  cities:
    a.cities === null
      ? sc.cities
      : sc.cities.filter((c) => a.cities?.includes(c.name)),
  viewports:
    a.viewports === null
      ? sc.viewports
      : Object.fromEntries(
          Object.entries(sc.viewports).filter(([k]) =>
            a.viewports?.includes(k),
          ),
        ),
  zooms: a.zooms ?? sc.zooms,
  filters: a.noFilters ? [] : sc.filters,
});

const sh = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8" }).trim();
  } catch {
    return "?";
  }
};

const main = async () => {
  const a = parseArgs(process.argv.slice(2), process.env);
  if (typeof a === "string") {
    const help = a === HELP;
    (help ? process.stdout : process.stderr).write(`${a}\n`);
    process.exit(help ? 0 : 2);
  }
  const scenario = applyArgs(
    JSON.parse(readFileSync(a.scenario, "utf8")) as Scenario,
    a,
  );
  const mint =
    a.auth === null
      ? undefined
      : () =>
          mintToken(
            a.auth ?? "",
            a.origin ?? defaultOrigin(a.auth ?? ""),
            a.email,
            a.password,
          );
  const token = a.token ?? (await (mint ?? (async () => ""))());
  const meta = {
    startedAt: new Date().toISOString(),
    api: a.api,
    label: a.label,
    harnessTree: `${sh("git", ["rev-parse", "--short", "HEAD"])}, ${sh("git", ["status", "--porcelain"]).split("\n").filter(Boolean).length} changed path(s)`,
    loadBefore: sh("uptime", []),
  };
  process.stderr.write(`map-perf: ${a.api} · ${meta.loadBefore}\n`);
  const result = await run({
    api: a.api,
    token,
    refresh: a.token === null ? mint : undefined,
    scenario,
    log: (l) => process.stderr.write(`  ${l}\n`),
  });
  const loadAfter = sh("uptime", []);
  const chips = kindChipFilters(scenario.filters);
  const report = renderReport(
    result.records,
    result.gestures,
    result.filters,
    chips,
  );
  process.stdout.write(
    [
      `## map-perf run ${meta.startedAt}`,
      `- API ${a.api}${a.label ? ` · ${a.label}` : ""}`,
      `- harness tree ${meta.harnessTree}`,
      `- load before: ${meta.loadBefore}`,
      `- load after: ${loadAfter}`,
      "",
      report,
      "",
    ].join("\n"),
  );
  if (a.json !== null) {
    writeFileSync(
      a.json,
      `${JSON.stringify({ meta: { ...meta, loadAfter }, scenario, ...result }, null, 1)}\n`,
    );
  }
  const failed = verdicts(result.records, result.gestures, chips).filter(
    (v) => !v.ok,
  );
  if (a.check && failed.length > 0) {
    process.stderr.write(`map-perf: ${failed.length} L1 budget(s) breached\n`);
    process.exit(1);
  }
};

if (import.meta.url === `file://${process.argv[1]}`) await main();
