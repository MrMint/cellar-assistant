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
  PLACES_TILE_LAYERS,
  PLACES_TILE_URL_TEMPLATE,
  placesTileQuery,
  placesTileSource,
  placesTileUrl,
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
