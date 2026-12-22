/**
 * MC-tiles on the client: the source definition (`tiles.ts`), the Next route
 * that carries a tile from the api (`app/api/tiles/proxy-tile.ts`, cookie →
 * bearer, L29), and the `proxy.ts` matcher line that lets it through.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CLUSTER_MAX_ZOOM,
  MAP_FILTER_TIMEOUT_HEADER,
  PLACES_TILE_PATH,
  parsePlacesTileRequest,
} from "@cellar-assistant/contracts";
import {
  BROWSER_TILE_CACHE_CONTROL,
  proxyTileRequest,
  TILE_PROXY_PREFIX,
  upstreamTileUrl,
} from "@/app/api/tiles/proxy-tile";
import { authOrigin, graphqlApiUrl } from "@/lib/api/config";
import { AUTH_BASE_PATH } from "@/lib/api/endpoints";
import type { FetchLike } from "@/lib/api/proxy";
import {
  API_TOKEN_COOKIE,
  apiTokenCookieValue,
  parseCookieHeader,
} from "@/lib/api/session-cookie";
import {
  FORCE_FILTER_TIMEOUT_KEY,
  forcedFilterTimeout,
  loadPlacesTile,
  notePlacesTile,
  PLACES_TILE_LAYERS,
  PLACES_TILE_PROTOCOL,
  PLACES_TILE_SOURCE_ID,
  PLACES_TILE_URL_TEMPLATE,
  PlacesTileError,
  placesTileFilterTimedOut,
  placesTileHttpUrl,
  placesTileQuery,
  placesTileSource,
  placesTileUrl,
  placesTileViewOf,
  RECOVERED_TILE_CACHE_CONTROL,
  rereadPlaces,
  resetPlacesTileTimeouts,
  setPlacesTileView,
  TIMED_OUT_TILE_EXPIRES,
} from "./tiles";

const APP_ORIGIN = "http://localhost:3000";
const API_ORIGIN = new URL(graphqlApiUrl()).origin;
const TOKEN_URL = `${authOrigin()}${AUTH_BASE_PATH}/token`;
const SESSION = "better-auth.session_token=abc.def";
const TOKEN = `eyJhbGciOiJFZERTQSJ9.${Buffer.from(
  JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900, sub: "v" }),
).toString("base64url")}.sig`;

describe("the places tile source", () => {
  test("is a vector source on the Next route, with ids promoted on both layers", () => {
    const source = placesTileSource(`${APP_ORIGIN}/`);
    assert.deepEqual(source, {
      type: "vector",
      tiles: [`${APP_ORIGIN}/api/tiles/places/{z}/{x}/{y}.mvt`],
      minzoom: 0,
      maxzoom: CLUSTER_MAX_ZOOM + 1,
      promoteId: { places: "id", clusters: "id" },
    });
    assert.deepEqual(PLACES_TILE_LAYERS, {
      places: "places",
      clusters: "clusters",
    });
    assert.ok(PLACES_TILE_URL_TEMPLATE.startsWith(TILE_PROXY_PREFIX));
  });

  test("puts the filters in a stable query string the api parses back", () => {
    const filters = {
      categories: ["wine_bar", "brewery"],
      minRating: 3.5,
      tierListIds: [
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      ],
      visitStatus: "unvisited" as const,
    };
    const query = placesTileQuery(filters);
    assert.equal(
      query,
      "?categories=brewery%2Cwine_bar&minRating=3.5&tierListIds=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa%2Cbbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&visitStatus=unvisited",
    );
    assert.equal(placesTileQuery({ categories: [], minRating: null }), "");
    // What the browser sends is what the api reads.
    assert.deepEqual(
      parsePlacesTileRequest("1/0/1.mvt", new URLSearchParams(query)),
      {
        z: 1,
        x: 0,
        y: 1,
        categories: ["brewery", "wine_bar"],
        minRating: 3.5,
        tierListIds: [
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        ],
        visitStatus: "unvisited",
      },
    );
    assert.equal(
      placesTileUrl(APP_ORIGIN, { minRating: 4 }),
      `${APP_ORIGIN}/api/tiles/places/{z}/{x}/{y}.mvt?minRating=4`,
    );
  });

  test("sends the list the map was opened from as fromListId (FR-16, C-3)", () => {
    const list = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const query = placesTileQuery({ fromListId: list });
    assert.equal(query, `?fromListId=${list}`);
    const parsed = parsePlacesTileRequest(
      "1/0/1.mvt",
      new URLSearchParams(query),
    );
    assert.equal("fromListId" in parsed ? parsed.fromListId : null, list);
    assert.equal(placesTileQuery({ fromListId: null }), "");
  });
});

describe("kinds on the tile URL (F-30, FR-8)", () => {
  test("the chips go as kinds=, sorted and once each, and the api parses them back", () => {
    const query = placesTileQuery({ kinds: ["wine", "coffee", "wine"] });
    assert.equal(query, "?kinds=coffee%2Cwine");
    const parsed = parsePlacesTileRequest(
      "13/1/2.mvt",
      new URLSearchParams(query.slice(1)),
    );
    assert.ok(!("error" in parsed));
    assert.deepEqual(parsed.kinds, ["coffee", "wine"]);
    assert.equal(placesTileQuery({ kinds: [] }), "");
    assert.equal(placesTileQuery({ kinds: null }), "");
  });
});

describe("the filter timeout (F-29, FR-8)", () => {
  const TILE = `http://app.test${PLACES_TILE_URL_TEMPLATE}`;
  const at = (z: number, x: number, y: number, q = "?minRating=4") =>
    `${TILE.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y))}${q}`;
  const respond =
    (status: number, headers: Record<string, string> = {}) =>
    async () =>
      new Response(status === 204 ? null : new Uint8Array([1, 2]), {
        status,
        headers,
      });
  const load = (fetchTile: typeof fetch, url: string) =>
    loadPlacesTile(fetchTile, () => "http:")(
      { url: url.replace("http://", `${PLACES_TILE_PROTOCOL}://`) },
      new AbortController(),
    );

  test("a protocol URL goes back to http(s) in the page's scheme", () => {
    assert.equal(
      placesTileHttpUrl(
        `${PLACES_TILE_PROTOCOL}://h.test/api/tiles/places/1/2/3.mvt`,
        "https:",
      ),
      "https://h.test/api/tiles/places/1/2/3.mvt",
    );
    assert.equal(
      placesTileHttpUrl("http://h.test/x", "https:"),
      "http://h.test/x",
    );
  });

  // The view the tiles above sit in: z5, x 9–10, y 12, asked with minRating=4.
  const VIEW = { z: 5, x0: 9, x1: 10, y0: 12, y1: 12, query: "?minRating=4" };
  const showing = (view: Partial<typeof VIEW> = {}) => {
    resetPlacesTileTimeouts();
    setPlacesTileView({ ...VIEW, ...view });
  };

  test("a tile with the header turns the notice on; the same tile without it turns it off", async () => {
    showing();
    const timeout = respond(200, {
      [MAP_FILTER_TIMEOUT_HEADER]: "1",
    }) as unknown as typeof fetch;
    const ok = respond(200) as unknown as typeof fetch;
    const result = await load(timeout, at(5, 9, 12));
    assert.equal(placesTileFilterTimedOut(), true);
    assert.ok(result.data instanceof ArrayBuffer);
    await load(ok, at(5, 9, 12));
    assert.equal(placesTileFilterTimedOut(), false);
  });

  test("a neighbour at the same zoom keeps it on; a new filter forgets it", () => {
    showing();
    notePlacesTile(at(5, 9, 12), true);
    notePlacesTile(at(5, 10, 12), false);
    assert.equal(placesTileFilterTimedOut(), true);
    setPlacesTileView({ ...VIEW, query: "?minRating=3" });
    assert.equal(placesTileFilterTimedOut(), false);
    setPlacesTileView(VIEW);
    assert.equal(placesTileFilterTimedOut(), false, "forgotten, not hidden");
  });

  test("C2-3: zoom in hides it, a tile there does not clear it, zoom back out shows it again", () => {
    showing();
    notePlacesTile(at(5, 9, 12), true);
    assert.equal(placesTileFilterTimedOut(), true);
    setPlacesTileView({
      z: 6,
      x0: 18,
      x1: 19,
      y0: 24,
      y1: 25,
      query: "?minRating=4",
    });
    notePlacesTile(at(6, 18, 24), false);
    assert.equal(
      placesTileFilterTimedOut(),
      false,
      "no timed-out tile on screen",
    );
    setPlacesTileView(VIEW);
    assert.equal(placesTileFilterTimedOut(), true, "back over tile A");
  });

  test("C2-3: panning away from the timed-out tile hides it", () => {
    showing();
    notePlacesTile(at(5, 9, 12), true);
    setPlacesTileView({ ...VIEW, x0: 20, x1: 21 });
    assert.equal(placesTileFilterTimedOut(), false);
    setPlacesTileView({ ...VIEW, x0: 20 + 32 - 11, x1: 9 + 32 });
    assert.equal(placesTileFilterTimedOut(), true, "a wrapped copy of it");
    setPlacesTileView(null);
    assert.equal(placesTileFilterTimedOut(), false, "no map");
  });

  test("C2-3: a timed-out tile comes back expired, and a tile that recovers stops expiring", async () => {
    showing();
    const timedOut = await load(
      respond(200, {
        [MAP_FILTER_TIMEOUT_HEADER]: "1",
      }) as unknown as typeof fetch,
      at(5, 9, 12),
    );
    assert.equal(timedOut.expires, TIMED_OUT_TILE_EXPIRES);
    assert.ok(
      new Date(TIMED_OUT_TILE_EXPIRES).getTime() > 0,
      "0 reads as none",
    );
    assert.ok(new Date(TIMED_OUT_TILE_EXPIRES).getTime() < Date.now());
    const recovered = await load(
      respond(200) as unknown as typeof fetch,
      at(5, 9, 12),
    );
    assert.equal(recovered.cacheControl, RECOVERED_TILE_CACHE_CONTROL);
    assert.equal(recovered.expires, undefined);
    const plain = await load(
      respond(200) as unknown as typeof fetch,
      at(5, 9, 12),
    );
    assert.equal(
      plain.cacheControl,
      undefined,
      "a tile that never timed out carries no expiry",
    );
  });

  test("the view covers the tiles MapLibre draws: zoom floored and clamped, edges inclusive", () => {
    const v = placesTileViewOf(
      { west: -180, east: 180, north: 85, south: -85 },
      1.7,
    );
    assert.deepEqual([v.z, v.x0, v.x1, v.y0, v.y1], [1, 0, 1, 0, 1]);
    const deep = placesTileViewOf(
      { west: 0, east: 0.001, north: 0.001, south: 0 },
      18,
      { minRating: 4 },
    );
    assert.equal(deep.z, CLUSTER_MAX_ZOOM + 1);
    assert.equal(deep.query, "?minRating=4");
  });

  test("F-35: a forced timeout answers every filtered tile as timed out, on a local host only", async () => {
    showing();
    let fetched = 0;
    const counting = (async () => {
      fetched += 1;
      return new Response(new Uint8Array([1]), { status: 200 });
    }) as unknown as typeof fetch;
    const forcedLoad = (url: string) =>
      loadPlacesTile(
        counting,
        () => "http:",
        () => true,
      )(
        { url: url.replace("http://", `${PLACES_TILE_PROTOCOL}://`) },
        new AbortController(),
      );
    const tile = await forcedLoad(at(5, 9, 12));
    assert.equal(fetched, 0);
    assert.equal(tile.expires, TIMED_OUT_TILE_EXPIRES);
    assert.equal(placesTileFilterTimedOut(), true);
    await forcedLoad(at(5, 9, 12, ""));
    await forcedLoad(at(5, 9, 12, "?fromListId=l1"));
    assert.equal(fetched, 2, "an unfiltered tile is fetched as ever");

    const on = {
      getItem: (key: string) => (key === FORCE_FILTER_TIMEOUT_KEY ? "1" : null),
    };
    assert.equal(forcedFilterTimeout({ hostname: "localhost" }, on), true);
    assert.equal(
      forcedFilterTimeout({ hostname: "cellar.localhost" }, on),
      true,
    );
    assert.equal(forcedFilterTimeout({ hostname: "127.0.0.1" }, on), true);
    assert.equal(
      forcedFilterTimeout({ hostname: "cellar-assistant.app" }, on),
      false,
    );
    assert.equal(
      forcedFilterTimeout({ hostname: "localhost.evil.test" }, on),
      false,
    );
    assert.equal(
      forcedFilterTimeout({ hostname: "localhost" }, { getItem: () => null }),
      false,
    );
    assert.equal(forcedFilterTimeout(undefined, on), false);
  });

  test("a failed tile throws with its status and notes nothing; a 204 is empty", async () => {
    showing();
    notePlacesTile(at(5, 9, 12), true);
    await assert.rejects(
      load(respond(503) as unknown as typeof fetch, at(5, 9, 12)),
      (e: unknown) => e instanceof PlacesTileError && e.status === 503,
    );
    assert.equal(placesTileFilterTimedOut(), true);
    const empty = await load(
      respond(204) as unknown as typeof fetch,
      at(5, 9, 12),
    );
    assert.equal((empty.data as ArrayBuffer).byteLength, 0);
    assert.equal(placesTileFilterTimedOut(), false);
  });
});

describe("the tile route (cookie → bearer)", () => {
  type Call = { url: string; headers: Headers };
  const stub = (tile: Response) => {
    const calls: Call[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url: String(url), headers: new Headers(init?.headers) });
      if (String(url) === TOKEN_URL) return Response.json({ token: TOKEN });
      if (String(url).startsWith(`${API_ORIGIN}${PLACES_TILE_PATH}/`)) {
        return tile;
      }
      throw new Error(`unexpected upstream ${String(url)}`);
    };
    return { calls, fetchImpl };
  };
  const tileRequest = (path: string, cookie: string | null) =>
    new Request(`${APP_ORIGIN}/api/tiles/places/${path}`, {
      headers: cookie === null ? {} : { cookie },
    });

  test("maps the browser path to the api's, query string included", () => {
    assert.equal(
      upstreamTileUrl(`${APP_ORIGIN}/api/tiles/places/3/1/2.mvt?minRating=4`),
      `${API_ORIGIN}/tiles/places/3/1/2.mvt?minRating=4`,
    );
    assert.equal(
      upstreamTileUrl(`${APP_ORIGIN}/api/tiles/other/1/0/0.mvt`),
      null,
    );
    assert.equal(upstreamTileUrl(`${APP_ORIGIN}/api/tiles/places/../x`), null);
  });

  test("sends the session's token as a bearer, never the cookie, and passes the tile back", async () => {
    const bytes = new Uint8Array([0x1a, 0x00]);
    const upstream = stub(
      new Response(bytes, {
        status: 200,
        headers: {
          "content-type": "application/vnd.mapbox-vector-tile",
          "cache-control": "private, max-age=60",
        },
      }),
    );
    const response = await proxyTileRequest(
      tileRequest("10/113/600.mvt?visitStatus=visited", SESSION),
      upstream.fetchImpl,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
    const toApi = upstream.calls.find((call) =>
      call.url.startsWith(API_ORIGIN),
    );
    assert.equal(
      toApi?.url,
      `${API_ORIGIN}/tiles/places/10/113/600.mvt?visitStatus=visited`,
    );
    assert.equal(toApi?.headers.get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(toApi?.headers.get("cookie"), null);
  });

  test("tells the browser to keep no tile, whoever's session it was (F-10)", async () => {
    const tokenCookie = await apiTokenCookieValue(
      parseCookieHeader(SESSION),
      TOKEN,
    );
    assert.ok(tokenCookie !== null);
    // A cached token: no exchange, no Set-Cookie, the api's headers as sent.
    const upstream = stub(
      new Response(new Uint8Array([0x1a, 0x00]), {
        status: 200,
        headers: {
          "content-type": "application/vnd.mapbox-vector-tile",
          "cache-control": "private, max-age=60",
          vary: "authorization",
        },
      }),
    );
    const response = await proxyTileRequest(
      tileRequest(
        "10/113/600.mvt",
        `${SESSION}; ${API_TOKEN_COOKIE}=${tokenCookie}`,
      ),
      upstream.fetchImpl,
    );
    assert.equal(response.status, 200);
    assert.equal(
      upstream.calls.some((call) => call.url === TOKEN_URL),
      false,
    );
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(BROWSER_TILE_CACHE_CONTROL, "private, no-store");
    assert.equal(response.headers.get("vary"), null);
  });

  test("a signed-out request is a 401 and never reaches the api", async () => {
    const upstream = stub(new Response(null, { status: 204 }));
    const response = await proxyTileRequest(
      tileRequest("1/0/0.mvt", null),
      upstream.fetchImpl,
    );
    assert.equal(response.status, 401);
    assert.equal(upstream.calls.length, 0);
  });

  test("a path that is not a tile is a 404", async () => {
    const upstream = stub(new Response(null, { status: 204 }));
    const response = await proxyTileRequest(
      tileRequest("1/0/0.png", SESSION),
      upstream.fetchImpl,
    );
    assert.equal(response.status, 404);
    assert.equal(upstream.calls.length, 0);
  });
});

describe("the signed-in middleware leaves the tile route alone", () => {
  test("/api/tiles is excluded from proxy.ts's matcher, pages are not", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../../../proxy.ts", import.meta.url)),
      "utf8",
    );
    const found = /"(\/\(\(\?!.*?\)\.\*\))"/.exec(source)?.[1];
    assert.ok(found !== undefined);
    const runs = new RegExp(`^${found}$`);
    assert.equal(runs.test("/api/tiles/places/10/113/600.mvt"), false);
    assert.equal(runs.test("/map"), true);
  });
});

describe("a place added or ranked here (MAP-10, MAP-4)", () => {
  const read = (source: unknown) => {
    const asked: string[] = [];
    rereadPlaces(
      {
        getSource: () => source,
        refreshTiles: (id) => asked.push(id),
      },
      () => asked.push("list"),
    );
    return asked;
  };
  test("reads the list and the pins again", () => {
    assert.deepEqual(read({}), ["list", PLACES_TILE_SOURCE_ID]);
  });
  test("before the tiles are on the map, only the list", () => {
    assert.deepEqual(read(undefined), ["list"]);
  });
});
