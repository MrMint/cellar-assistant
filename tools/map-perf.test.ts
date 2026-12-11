import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  classifyHttp,
  defaultOrigin,
  type GestureRecord,
  gestureTiles,
  gestureViews,
  HELP,
  jwtExpiry,
  kindChipFilters,
  parseArgs,
  percentile,
  pool,
  project,
  type RequestRecord,
  run,
  type Scenario,
  screenSizes,
  tileCover,
  tileKey,
  tileQuery,
  verdicts,
  viewBounds,
} from "./map-perf.ts";

const phone = { width: 390, height: 844 };
const desktop = { width: 1440, height: 900 };
const keys = (tiles: { z: number; x: number; y: number }[]) =>
  tiles.map(tileKey).sort();

// Hand-checked: each case's tiles were worked out on paper from the Web Mercator formulas
// (world = 512·2^zoom CSS px, tile z = floor(zoom)), not from tileCover itself.
describe("tileCover (MapLibre's cover for a 512-px vector source)", () => {
  it("z0: the whole world is one tile, at either viewport", () => {
    assert.deepEqual(keys(tileCover({ lng: 0, lat: 0, zoom: 0, ...phone })), [
      "0/0/0",
    ]);
    // 1440 px wide over a 512-px world: MapLibre draws wrapped copies of the one tile.
    assert.deepEqual(
      keys(tileCover({ lng: 0, lat: 0, zoom: 0.5, ...desktop })),
      ["0/0/0"],
    );
  });

  it("z1: a phone at 0,0 sees all four; the desktop's wrapped copies collapse to them", () => {
    // phone: x 0.5 ± 195/1024 → tiles 0..1; y 0.5 ± 422/1024 → 0..1
    assert.deepEqual(keys(tileCover({ lng: 0, lat: 0, zoom: 1, ...phone })), [
      "1/0/0",
      "1/0/1",
      "1/1/0",
      "1/1/1",
    ]);
    // desktop: x 0.5 ± 720/1024 → -1..2, wrapped to 0..1
    assert.deepEqual(keys(tileCover({ lng: 0, lat: 0, zoom: 1, ...desktop })), [
      "1/0/0",
      "1/0/1",
      "1/1/0",
      "1/1/1",
    ]);
  });

  it("z2: desktop at 0,0 is x 0..3, y 1..2", () => {
    // x 0.5 ± 720/2048 = 0.148..0.852 → ·4 = 0.59..3.41; y 0.5 ± 450/2048 → 1.12..2.88
    const got = keys(tileCover({ lng: 0, lat: 0, zoom: 2, ...desktop }));
    assert.equal(got.length, 8);
    assert.deepEqual(got, [
      "2/0/1",
      "2/0/2",
      "2/1/1",
      "2/1/2",
      "2/2/1",
      "2/2/2",
      "2/3/1",
      "2/3/2",
    ]);
  });

  it("the antimeridian: a phone at 179.9°E, z6, takes columns 63 and 0", () => {
    // x 0.999722 ± 195/32768 → ·64 = 63.60..64.36 → 63, 64≡0; y 0.5 ± 422/32768 → 31.18..32.82
    assert.deepEqual(
      keys(tileCover({ lng: 179.9, lat: 0, zoom: 6, ...phone })),
      ["6/0/31", "6/0/32", "6/63/31", "6/63/32"],
    );
  });

  it("Tokyo z3 on a desktop wraps past 180° to column 0", () => {
    const got = keys(
      tileCover({ lng: 139.6917, lat: 35.6895, zoom: 3, ...desktop }),
    );
    assert.ok(got.includes("3/0/3"));
    assert.equal(got.length, 12);
  });

  it("Chicago z12 on a phone: x 1050..1051, y 1521..1523, nearest the centre first", () => {
    // centre 1050.968, 1522.370 in tiles: 502 px and 189 px into 1050/1522;
    // ±195 px → 307..697 (into 1051); ±422 px → -233..611 (1521 and 1523)
    const p = project(-87.6298, 41.8781);
    assert.equal(Math.floor(p.x * 4096), 1050);
    assert.equal(Math.floor(p.y * 4096), 1522);
    const tiles = tileCover({
      lng: -87.6298,
      lat: 41.8781,
      zoom: 12,
      ...phone,
    });
    assert.deepEqual(keys(tiles), [
      "12/1050/1521",
      "12/1050/1522",
      "12/1050/1523",
      "12/1051/1521",
      "12/1051/1522",
      "12/1051/1523",
    ]);
    assert.equal(tileKey(tiles[0] ?? { z: 0, x: 0, y: 0 }), "12/1050/1522");
  });

  it("a fractional zoom floors, and the source's maxzoom (18) caps it", () => {
    assert.ok(
      tileCover({ lng: 0, lat: 0, zoom: 12.99, ...phone }).every(
        (t) => t.z === 12,
      ),
    );
    assert.ok(
      tileCover({ lng: 0, lat: 0, zoom: 20, ...phone }).every(
        (t) => t.z === 18,
      ),
    );
  });

  it("a tile that only touches the viewport edge is left out", () => {
    // At z1 a 512-px-wide view centred on x=0.25 spans exactly tile 0 (0..0.5 of the world).
    const tiles = tileCover({
      lng: -90,
      lat: 0,
      zoom: 1,
      width: 512,
      height: 100,
    });
    assert.deepEqual([...new Set(tiles.map((t) => t.x))], [0]);
  });

  it("rows past the poles are not requested", () => {
    const tiles = tileCover({ lng: 0, lat: 84, zoom: 3, ...desktop });
    assert.ok(tiles.every((t) => t.y >= 0 && t.y < 8));
  });
});

describe("gestures", () => {
  it("a gesture asks only for tiles the sequence has not fetched", () => {
    const seq = gestureTiles(
      gestureViews({ lng: -87.6298, lat: 41.8781, zoom: 12, ...phone }, 150),
    );
    assert.deepEqual(
      seq.map((g) => g.gesture),
      ["cold open", "pan", "zoom in", "zoom out"],
    );
    assert.equal(seq[0]?.tiles.length, 6);
    // 150 px east: 652..1042 px of column 1050 → still 1050..1051
    assert.equal(seq[1]?.tiles.length, 0);
    assert.ok((seq[2]?.tiles ?? []).every((t) => t.z === 13));
    assert.equal(seq[3]?.tiles.length, 0);
  });

  it("viewBounds holds the centre and is narrower than it is tall on a phone", () => {
    const b = viewBounds({ lng: -87.6298, lat: 41.8781, zoom: 12, ...phone });
    assert.ok(
      b.west < -87.6298 &&
        b.east > -87.6298 &&
        b.south < 41.8781 &&
        b.north > 41.8781,
    );
    assert.ok(Math.abs(b.east - b.west - (390 / (512 * 4096)) * 360) < 1e-9);
  });
});

describe("stats, classes and verdicts", () => {
  it("percentile is nearest-rank", () => {
    assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
    assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
    assert.ok(Number.isNaN(percentile([], 95)));
  });

  it("a 503 with retry-after is the L5 timeout; without it, an ordinary 5xx", () => {
    assert.equal(classifyHttp(200, null), "ok");
    assert.equal(classifyHttp(204, null), "ok");
    assert.equal(classifyHttp(503, "5"), "timeout503");
    assert.equal(classifyHttp(503, null), "5xx");
    assert.equal(classifyHttp(502, "5"), "5xx");
    assert.equal(classifyHttp(401, null), "4xx");
  });

  const rec = (over: Partial<RequestRecord>): RequestRecord => ({
    kind: "tile",
    city: "Tokyo",
    viewport: "phone",
    zoom: 12,
    gesture: "cold open",
    filter: "unfiltered",
    ms: 50,
    bytes: 10,
    status: 200,
    cls: "ok",
    tile: "12/1/1",
    ...over,
  });
  const gest = (over: Partial<GestureRecord>): GestureRecord => ({
    city: "Tokyo",
    viewport: "phone",
    zoom: 12,
    gesture: "cold open",
    filter: "unfiltered",
    tiles: 6,
    ms: 100,
    ...over,
  });

  it("passes a run inside every budget", () => {
    const v = verdicts(
      [
        rec({}),
        rec({ kind: "inViewFirst", tile: undefined }),
        rec({ kind: "towns", tile: undefined }),
      ],
      [gest({})],
    );
    assert.deepEqual(
      v.filter((x) => !x.ok),
      [],
    );
  });

  it("fails a slow tile, a slow max, a 503 and a slow gesture; L1 ignores filtered requests", () => {
    const v = verdicts(
      [
        rec({ ms: 600 }),
        rec({ tile: "14/1/1", cls: "timeout503", status: 503 }),
        rec({ filter: "drinks", ms: 9000, tile: "9/1/1" }),
        rec({ kind: "inViewFirst", tile: undefined }),
        rec({ kind: "towns", tile: undefined }),
      ],
      [gest({ ms: 400 }), gest({ filter: "drinks", ms: 9000 })],
    );
    const failed = v.filter((x) => !x.ok).map((x) => x.budget);
    assert.ok(failed.some((b) => b.includes("Tokyo z12")));
    assert.ok(failed.some((b) => b.startsWith("phone gesture")));
    assert.ok(failed.some((b) => b.startsWith("zero 5xx")));
    assert.ok(!failed.some((b) => b.startsWith("tile") && b.includes("z9")));
  });

  it("FR-4: a kind chip's tile is held to 800 ms to z12 and 300 ms from z13, and never a 503", () => {
    const v = verdicts(
      [
        rec({ filter: "coffee chip", tile: "9/1/1", ms: 700 }),
        rec({ filter: "coffee chip", tile: "12/1/1", ms: 900 }),
        rec({ filter: "coffee chip", tile: "13/1/1", ms: 290 }),
        rec({ filter: "coffee chip", tile: "14/1/1", ms: 310 }),
        rec({
          filter: "coffee chip",
          tile: "6/1/1",
          cls: "timeout503",
          status: 503,
        }),
      ],
      [],
      new Set(["coffee chip"]),
    );
    const fr4 = (k: string) =>
      v.find((x) => x.budget.startsWith("FR-4") && x.budget.endsWith(k));
    assert.equal(fr4("coffee chip · Tokyo z9")?.ok, true);
    assert.equal(fr4("coffee chip · Tokyo z12")?.ok, false);
    assert.equal(fr4("coffee chip · Tokyo z13")?.ok, true);
    assert.equal(fr4("coffee chip · Tokyo z14")?.ok, false);
    assert.equal(fr4("coffee chip · Tokyo z6")?.ok, false);
    assert.match(fr4("coffee chip · Tokyo z6")?.detail ?? "", /503 1/);
    assert.ok(v.every((x) => x.info !== true));
  });

  it("F-37: a category list's tiles are info, not FAIL, however slow; a 503 still fails", () => {
    const v = verdicts(
      [
        rec({ filter: "drinks", tile: "9/1/1", ms: 9000 }),
        rec({ filter: "drinks", tile: "14/1/1", ms: 4000 }),
        rec({
          filter: "drinks",
          tile: "6/1/1",
          cls: "timeout503",
          status: 503,
        }),
      ],
      [],
      kindChipFilters([
        { name: "coffee chip", kinds: ["coffee"] },
        { name: "drinks", categories: ["bar", "pub"] },
        { name: "coffee, rated", kinds: ["coffee"], minRating: 4 },
      ]),
    );
    const fr4 = (k: string) =>
      v.find((x) => x.budget.startsWith("FR-4") && x.budget.endsWith(k));
    assert.equal(fr4("drinks · Tokyo z9")?.ok, true);
    assert.equal(fr4("drinks · Tokyo z9")?.info, true);
    assert.equal(fr4("drinks · Tokyo z14")?.ok, true);
    assert.equal(fr4("drinks · Tokyo z6")?.ok, false);
    assert.deepEqual(
      [
        ...kindChipFilters([
          { name: "coffee chip", kinds: ["coffee"] },
          { name: "drinks", categories: ["bar"] },
          { name: "coffee, rated", kinds: ["coffee"], minRating: 4 },
        ]),
      ],
      ["coffee chip"],
    );
  });

  it("FR-6: sums a cold open's tiles from z13 per screen, gzipped, and budgets the phone's", () => {
    const records = [
      rec({ tile: "13/1/1", bytes: 400_000, gzBytes: 150 * 1024 }),
      rec({ tile: "13/1/2", bytes: 400_000, gzBytes: 120 * 1024 }),
      rec({ tile: "13/1/3", gesture: "pan", gzBytes: 999 * 1024 }),
      rec({ tile: "12/1/1", gzBytes: 999 * 1024 }),
      rec({ tile: "13/1/1", viewport: "desktop", gzBytes: 300 * 1024 }),
    ];
    const s = screenSizes(records);
    const phone13 = s.find((x) => x.viewport === "phone" && x.zoom === 13);
    assert.equal(phone13?.tiles, 2);
    assert.equal(phone13?.gzBytes, 270 * 1024);
    assert.equal(s.length, 2);
    const fr6 = verdicts(records, []).filter((x) =>
      x.budget.startsWith("FR-6"),
    );
    assert.equal(fr6.length, 1, "desktop screens are reported, not budgeted");
    assert.equal(fr6[0]?.ok, false);
  });
});

describe("CLI and wire format", () => {
  it("parses its flags and refuses a run with no way to a token", () => {
    assert.equal(parseArgs(["--help"]), HELP);
    assert.match(String(parseArgs(["--api", "http://x"])), /--auth/);
    const a = parseArgs([
      "--api",
      "http://127.0.0.1:3381/",
      "--auth",
      "http://127.0.0.1:3382",
      "--check",
      "--zooms",
      "3,17",
    ]);
    assert.ok(typeof a !== "string");
    assert.equal(a.api, "http://127.0.0.1:3381");
    assert.deepEqual(a.zooms, [3, 17]);
    assert.equal(a.check, true);
    const t = parseArgs(["--api", "http://x"], { MAP_PERF_TOKEN: "jwt" });
    assert.ok(typeof t !== "string" && t.token === "jwt");
  });

  it("the default origin is the web port, two below the actor host", () => {
    assert.equal(
      defaultOrigin("http://127.0.0.1:3382"),
      "http://localhost:3380",
    );
    assert.equal(
      defaultOrigin("http://127.0.0.1:3362"),
      "http://localhost:3360",
    );
  });

  it("builds the tile query string as the client does (sorted, comma-joined)", () => {
    assert.equal(tileQuery(null), "");
    assert.equal(
      tileQuery({ name: "x", categories: ["pub", "bar"], minRating: 4 }),
      "?categories=bar%2Cpub&minRating=4",
    );
    assert.equal(tileQuery({ name: "c", kinds: ["coffee"] }), "?kinds=coffee");
  });

  it("pool keeps at most `limit` in flight and keeps order", async () => {
    let inFlight = 0;
    let peak = 0;
    const jobs = Array.from({ length: 20 }, (_, i) => async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return i;
    });
    const out = await pool(6, jobs);
    assert.equal(peak, 6);
    assert.deepEqual(
      out,
      Array.from({ length: 20 }, (_, i) => i),
    );
  });
});

describe("run against a fake API", () => {
  const jwt = (exp: number) =>
    `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
  const scenario: Scenario = {
    viewports: { phone },
    cities: [{ name: "Chicago", lng: -87.6298, lat: 41.8781 }],
    zooms: [12],
    panPx: 150,
    concurrency: 6,
    inViewPageSize: 100,
    inViewMaxPages: 5,
    requestTimeoutMs: 5000,
    filters: [],
  };
  // Answers only `Bearer <accepted>`; 401 otherwise, as the api does for a lapsed token.
  const serve = async (accepted: () => string) => {
    const server = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${accepted()}`) {
        res.writeHead(401).end("Invalid or expired token");
        return;
      }
      if (req.url?.startsWith("/tiles/places/")) {
        res
          .writeHead(200, {
            "content-type": "application/vnd.mapbox-vector-tile",
          })
          .end("tile");
        return;
      }
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        const q = String(JSON.parse(body).query);
        const data = q.includes("myTierLists")
          ? {
              myTierLists: {
                __typename: "TierListConnection",
                pageInfo: { hasNextPage: false, endCursor: "" },
                edges: [{ node: { id: "l1", listType: "place" } }],
              },
            }
          : q.includes("mapTownPoints")
            ? {
                mapTownPoints: {
                  __typename: "MapTownPointConnection",
                  edges: [],
                },
              }
            : {
                mapInView: {
                  __typename: "MapInViewConnection",
                  totalCount: 0,
                  pageInfo: { hasNextPage: false, endCursor: null },
                  edges: [],
                },
              };
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ data }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return {
      server,
      api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    };
  };

  it("jwtExpiry reads exp, and null for anything else", () => {
    assert.equal(jwtExpiry(jwt(1234)), 1234);
    assert.equal(jwtExpiry("not-a-jwt"), null);
  });

  it("re-mints a token about to lapse before the gesture that would use it", async () => {
    const soon = jwt(Math.floor(Date.now() / 1000) + 60);
    const fresh = jwt(Math.floor(Date.now() / 1000) + 900);
    let current = soon;
    const { server, api } = await serve(() => current);
    let minted = 0;
    try {
      const r = await run({
        api,
        token: soon,
        scenario,
        refresh: async () => {
          minted++;
          current = fresh;
          return fresh;
        },
      });
      assert.equal(minted, 1);
      assert.ok(r.records.every((x) => x.cls === "ok"));
      assert.deepEqual(r.records.filter((x) => x.kind === "tile").length, 9);
      assert.equal(r.records.filter((x) => x.kind === "towns").length, 1);
    } finally {
      server.close();
    }
  });

  it("marks a tile's first request in the run apart from its repeats", async () => {
    const tok = jwt(Math.floor(Date.now() / 1000) + 900);
    const { server, api } = await serve(() => tok);
    try {
      // The same sequence twice: every tile of the second is a repeat.
      const r = await run({
        api,
        token: tok,
        scenario: { ...scenario, zooms: [12, 12] },
      });
      const tiles = r.records.filter((x) => x.kind === "tile");
      assert.equal(tiles.length, 18);
      assert.ok(tiles.slice(0, 9).every((x) => x.firstRead === true));
      assert.ok(tiles.slice(9).every((x) => x.firstRead === false));
    } finally {
      server.close();
    }
  });

  it("stops at the first 401 rather than report void numbers", async () => {
    const tok = jwt(Math.floor(Date.now() / 1000) + 900);
    let accepted = tok;
    const { server, api } = await serve(() => accepted);
    try {
      // Lists answer, then the token is refused from the first tile on.
      const p = run({
        api,
        token: tok,
        scenario,
        log: () => {
          accepted = "other";
        },
      });
      await assert.rejects(p, /401 at tile Chicago phone z12 cold open/);
    } finally {
      server.close();
    }
  });
});

// ---- scripts/perf/load-places.sh: its refusals, with a fake docker -----------------------------

describe("load-places.sh refuses anything but this worktree's stack", () => {
  const dir = mkdtempSync(join(tmpdir(), "load-places-"));
  const docker = join(dir, "docker");
  // `docker port` answers FAKE_PUBLISHED; every other docker call is a failure the test would see.
  writeFileSync(
    docker,
    [
      "#!/bin/sh",
      'if [ "$1" = port ]; then [ -n "$FAKE_PUBLISHED" ] && echo "$FAKE_PUBLISHED"; exit 0; fi',
      // `docker exec <c> df -P -B1 <dir>`: the Docker VM disk with FAKE_FREE bytes available.
      'case "$*" in *" df "*) echo "Filesystem 1-blocks Used Available Capacity Mounted"; echo "/dev/vda1 0 0 $FAKE_FREE 0% /"; exit 0 ;; esac',
      'echo "fake docker: $*" >&2; exit 97',
      "",
    ].join("\n"),
  );
  chmodSync(docker, 0o755);
  const envFile = (project: string, port: string) => {
    const f = join(dir, `${project}-${port}.env`);
    writeFileSync(
      f,
      `export COMPOSE_PROJECT_NAME=${project}\nexport POSTGRES_PORT=${port}\nexport ACTORS_DAPR_HTTP_PORT=3882\n`,
    );
    return f;
  };
  const dump = join(dir, "places.tsv.gz");
  writeFileSync(dump, "");
  const load = (args: string[], env: Record<string, string>) =>
    spawnSync(
      "bash",
      [
        join(import.meta.dirname, "..", "scripts", "perf", "load-places.sh"),
        ...args,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          DOCKER: docker,
          LOAD_PLACES_STACK_ENV: envFile("cellar-wt", "5813"),
          FAKE_PUBLISHED: "127.0.0.1:5813",
          ...env,
        },
      },
    );

  it("refuses any host but 127.0.0.1", () => {
    for (const host of ["localhost", "10.0.0.5", "db.example.com"]) {
      const r = load(["--host", host, "--dry-run", dump], {});
      assert.equal(r.status, 2);
      assert.match(r.stderr, /refusing host/);
    }
  });

  it("refuses a port that is not this worktree's, and the shared lane's 5433", () => {
    let r = load(["--port", "5793", "--dry-run", dump], {});
    assert.equal(r.status, 2);
    assert.match(r.stderr, /this worktree's Postgres is 5813/);
    r = load(["--port", "5433", "--dry-run", dump], {});
    assert.equal(r.status, 2);
    assert.match(r.stderr, /shared lane/);
  });

  it("refuses the shared lane's compose project", () => {
    const r = load(["--dry-run", dump], {
      LOAD_PLACES_STACK_ENV: envFile("cellar-stack", "5813"),
    });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /shared lane/);
  });

  it("refuses when the container does not publish 5432 on 127.0.0.1:<port>", () => {
    for (const published of ["", "0.0.0.0:5813", "127.0.0.1:5814"]) {
      const r = load(["--dry-run", dump], { FAKE_PUBLISHED: published });
      assert.equal(r.status, 2, published);
      assert.match(r.stderr, /does not publish 5432 on 127\.0\.0\.1:5813/);
    }
  });

  it("refuses bad arguments before touching docker", () => {
    assert.match(load([], {}).stderr, /give a dump file or --synthetic/);
    assert.match(load(["--synthetic", "0"], {}).stderr, /positive count/);
    assert.match(load(["--synthetic", "10", dump], {}).stderr, /not both/);
    assert.match(load([join(dir, "missing.gz")], {}).stderr, /no such file/);
  });

  const GB = 1024 ** 3;
  it("refuses a load without room on the Docker VM disk for it and the rebuild", () => {
    // 1000 synthetic rows need ~1 MB; the rebuild's shadow copy needs 6 GB on top.
    let r = load(["--synthetic", "1000"], { FAKE_FREE: String(5 * GB) });
    assert.equal(r.status, 2);
    assert.match(
      r.stderr,
      /this load needs 6 GB free on the Docker VM disk; it has 5 GB/,
    );
    assert.doesNotMatch(r.stderr, /fake docker/);
    // --no-index drops the rebuild's share: 5 GB is room enough, so it goes on to psql (the fake
    // docker's failure) rather than refusing.
    r = load(["--synthetic", "1000", "--no-index"], {
      FAKE_FREE: String(5 * GB),
    });
    assert.doesNotMatch(r.stderr, /needs .* GB free/);
    assert.match(r.stderr, /fake docker: exec -i cellar-wt-postgres-1 psql/);
  });

  it("--index-only checks the rebuild's room and loads nothing", () => {
    const r = load(["--index-only"], { FAKE_FREE: String(2 * GB) });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /shadow copy needs 6 GB free/);
    assert.match(
      load(["--index-only", "--synthetic", "5"], {}).stderr,
      /loads nothing/,
    );
    assert.match(load(["--index-only", "--no-index"], {}).stderr, /do nothing/);
    const dry = load(["--index-only", "--dry-run"], {});
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stderr, /rebuild the map index only/);
  });

  it("accepts this worktree's own stack (dry run: checks the target, loads nothing)", () => {
    const r = load(["--dry-run", "--synthetic", "1000", "--seed", "7"], {});
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /target cellar-wt-postgres-1 \(127\.0\.0\.1:5813\)/);
    assert.match(r.stderr, /1000 synthetic places \(seed 7\)/);
    assert.doesNotMatch(r.stderr, /fake docker/);
  });
});
