/**
 * `GET /tiles/places/{z}/{x}/{y}.mvt` (MC-tiles, L18): the JWT check
 * `/graphql` uses, the actor addressed by the viewer alone, the query string
 * parsed into the actor's filters, `private` caching, 204 for an empty tile.
 */
import { type AddressInfo, connect } from "node:net";
import {
  BudgetExceededError,
  MAP_FILTER_TIMEOUT_HEADER,
  mapTileActorId,
  PLACES_TILE_PATH,
  TILE_CACHE_CONTROL,
  TILE_CONTENT_TYPE,
  ValidationError,
} from "@cellar-assistant/contracts";
import { GraphQLError } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiContext } from "./context.ts";
import { stubSidecar, testContext } from "./testing.ts";
import { servePlacesTile } from "./tiles.ts";
import { createApiServer, createApiYoga } from "./yoga.ts";

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

const BYTES = Buffer.from([0x1a, 0x02, 0x08, 0x01]);

const request = (path: string, init: RequestInit = {}) =>
  new Request(`http://api.test${PLACES_TILE_PATH}/${path}`, init);

const withTile = (tile: {
  bytes: string;
  empty: boolean;
  filterTimeout?: boolean;
}) => {
  const sidecar = stubSidecar({ "MapActor.tile": () => tile });
  const context = async (): Promise<ApiContext> =>
    testContext(sidecar.invoke, viewer);
  return { ...sidecar, deps: { context } };
};

describe("the places tile route", () => {
  it("answers the actor's bytes as an MVT, privately cached", async () => {
    const { deps, calls } = withTile({
      bytes: BYTES.toString("base64"),
      empty: false,
    });
    const response = await servePlacesTile(request("10/113/600.mvt"), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(TILE_CONTENT_TYPE);
    expect(response.headers.get("cache-control")).toBe(TILE_CACHE_CONTROL);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(BYTES);
    // Addressed by the viewer's tile shard (L4), with the viewer's ctx.
    expect(calls).toHaveLength(1);
    expect(calls[0]?.actorType).toBe("MapActor");
    expect(calls[0]?.actorId).toBe(mapTileActorId(viewer.id, 10, 113, 600));
    expect(calls[0]?.actorId).toBe(`${viewer.id}:t1`);
    expect(calls[0]?.args[0]).toMatchObject({ viewerId: viewer.id });
  });

  it("204s an empty tile, still private", async () => {
    const { deps } = withTile({ bytes: "", empty: true });
    const response = await servePlacesTile(request("3/1/2.mvt"), deps);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe(TILE_CACHE_CONTROL);
  });

  it("answers a filter timeout 200, empty, with the timeout header and no-store (F-29, FR-8)", async () => {
    const { deps } = withTile({ bytes: "", empty: true, filterTimeout: true });
    const response = await servePlacesTile(
      request("5/9/12.mvt?categories=cafe&minRating=4"),
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get(MAP_FILTER_TIMEOUT_HEADER)).toBe("1");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.arrayBuffer()).byteLength).toBe(0);
  });

  it("sends no timeout header on an ordinary tile (F-29)", async () => {
    const empty = await servePlacesTile(
      request("3/1/2.mvt"),
      withTile({ bytes: "", empty: true }).deps,
    );
    const full = await servePlacesTile(
      request("3/1/2.mvt"),
      withTile({ bytes: BYTES.toString("base64"), empty: false }).deps,
    );
    expect(empty.headers.get(MAP_FILTER_TIMEOUT_HEADER)).toBeNull();
    expect(full.headers.get(MAP_FILTER_TIMEOUT_HEADER)).toBeNull();
  });

  it("parses the filters out of the query string", async () => {
    const { deps, calls } = withTile({ bytes: "", empty: true });
    await servePlacesTile(
      request(
        "12/1050/1500.mvt?categories=wine_bar,brewery&minRating=3.5" +
          "&tierListIds=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa,bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&visitStatus=VISITED",
      ),
      deps,
    );
    expect(calls[0]?.args[1]).toEqual({
      z: 12,
      x: 1050,
      y: 1500,
      categories: ["wine_bar", "brewery"],
      minRating: 3.5,
      tierListIds: [
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      ],
      visitStatus: "visited",
    });
  });

  it("refuses a malformed tile or filter before any actor call", async () => {
    for (const path of [
      "10/113.mvt",
      "10/113/600.png",
      "2/4/0.mvt",
      "23/0/0.mvt",
      "10/1/1.mvt?minRating=lots",
      "10/1/1.mvt?visitStatus=sometimes",
    ]) {
      const { deps, calls } = withTile({ bytes: "", empty: true });
      const response = await servePlacesTile(request(path), deps);
      expect([path, response.status]).toEqual([path, 400]);
      expect(calls).toHaveLength(0);
    }
  });

  it("refuses an anonymous request, and an invalid token with its own status", async () => {
    const anonymous = stubSidecar({});
    const anon = await servePlacesTile(request("1/0/0.mvt"), {
      context: async () => testContext(anonymous.invoke, null),
    });
    expect(anon.status).toBe(401);
    expect(anonymous.calls).toHaveLength(0);

    const rejected = await servePlacesTile(request("1/0/0.mvt"), {
      context: async () => {
        throw new GraphQLError("Invalid or expired token", {
          extensions: { code: "UNAUTHENTICATED", http: { status: 401 } },
        });
      },
    });
    expect(rejected.status).toBe(401);
  });

  it("maps an actor refusal to its status and hides anything else", async () => {
    const refused = stubSidecar({
      "MapActor.tile": () => {
        throw new ValidationError("no such tile");
      },
    });
    const bad = await servePlacesTile(request("1/0/0.mvt"), {
      context: async () => testContext(refused.invoke, viewer),
    });
    expect(bad.status).toBe(400);

    const broken = stubSidecar({
      "MapActor.tile": () => {
        throw new Error("daprd said: secret internals");
      },
    });
    const masked = await servePlacesTile(request("1/0/0.mvt"), {
      context: async () => testContext(broken.invoke, viewer),
    });
    expect(masked.status).toBe(502);
    expect(await masked.text()).not.toContain("secret");
  });

  it("answers a statement timeout 503 with retry-after (L5)", async () => {
    const slow = stubSidecar({
      "MapActor.tile": () => {
        throw new BudgetExceededError("57014", "STATEMENT_TIMEOUT");
      },
    });
    const response = await servePlacesTile(request("2/1/1.mvt"), {
      context: async () => testContext(slow.invoke, viewer),
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");

    // Any other budget refusal keeps its 429.
    const spent = stubSidecar({
      "MapActor.tile": () => {
        throw new BudgetExceededError("spent", "USER_CAP");
      },
    });
    const other = await servePlacesTile(request("2/1/1.mvt"), {
      context: async () => testContext(spent.invoke, viewer),
    });
    expect(other.status).toBe(429);
  });

  it("sends neighbouring tiles to different actors (L4)", async () => {
    const { deps, calls } = withTile({ bytes: "", empty: true });
    for (const [x, y] of [
      [8, 4],
      [9, 4],
      [10, 4],
      [8, 5],
      [9, 5],
      [10, 5],
    ] as const) {
      await servePlacesTile(request(`12/${x}/${y}.mvt`), deps);
    }
    expect(new Set(calls.map((call) => call.actorId)).size).toBe(6);
  });

  it("refuses a tierListIds that is not a uuid before the actor (F-11)", async () => {
    const { deps, calls } = withTile({ bytes: "", empty: true });
    const response = await servePlacesTile(
      request("3/1/2.mvt?tierListIds=abc"),
      deps,
    );
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("forwards fromListId, the list the pins rank on (H5-24)", async () => {
    const { deps, calls } = withTile({ bytes: "", empty: true });
    await servePlacesTile(
      request("3/1/2.mvt?fromListId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
      deps,
    );
    expect(calls[0]?.args[1]).toMatchObject({
      fromListId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
    await servePlacesTile(request("3/1/2.mvt?fromListId="), deps);
    expect(calls[1]?.args[1]).not.toHaveProperty("fromListId");
  });

  it("refuses a fromListId that is not a uuid before the actor (H5-24)", async () => {
    const { deps, calls } = withTile({ bytes: "", empty: true });
    for (const value of [
      "abc",
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa,x",
      "'; drop",
    ]) {
      const response = await servePlacesTile(
        request(`3/1/2.mvt?fromListId=${encodeURIComponent(value)}`),
        deps,
      );
      expect(response.status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it("refuses anything but GET and HEAD", async () => {
    const { deps } = withTile({ bytes: "", empty: true });
    const response = await servePlacesTile(
      request("1/0/0.mvt", { method: "POST" }),
      deps,
    );
    expect(response.status).toBe(405);
  });
});

describe("the route is mounted on the api server", () => {
  let close: (() => void) | null = null;
  afterEach(() => close?.());

  it("serves /tiles/places beside /graphql", async () => {
    const { deps, calls } = withTile({
      bytes: BYTES.toString("base64"),
      empty: false,
    });
    const yoga = createApiYoga({ context: deps.context, plugins: [] });
    const server = createApiServer(yoga, deps);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    close = () => server.close();
    const { port } = server.address() as AddressInfo;
    const response = await fetch(
      `http://127.0.0.1:${port}${PLACES_TILE_PATH}/10/113/600.mvt?minRating=4`,
      { headers: { authorization: "Bearer anything" } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(TILE_CACHE_CONTROL);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(BYTES);
    expect(calls[0]?.args[1]).toMatchObject({ minRating: 4 });
  });

  it("answers a request with a malformed Host and stays up (F-9)", async () => {
    const { deps } = withTile({
      bytes: BYTES.toString("base64"),
      empty: false,
    });
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    const yoga = createApiYoga({ context: deps.context, plugins: [] });
    const server = createApiServer(yoga, deps);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    close = () => {
      process.off("unhandledRejection", onRejection);
      server.close();
    };
    const { port } = server.address() as AddressInfo;
    for (const host of ["x:99999", "a b", "[::1"]) {
      const head = await new Promise<string>((resolve, reject) => {
        const socket = connect(port, "127.0.0.1", () => {
          socket.write(
            `GET ${PLACES_TILE_PATH}/1/0/0.mvt HTTP/1.1\r\nHost: ${host}\r\n` +
              "Authorization: Bearer anything\r\nConnection: close\r\n\r\n",
          );
        });
        let text = "";
        socket.on("data", (chunk) => {
          text += chunk.toString("latin1");
        });
        socket.on("end", () => resolve(text));
        socket.on("error", reject);
      });
      // Answered, from a fixed base: the Host never reaches `new Request`.
      expect(head).toMatch(/^HTTP\/1\.1 (200|400) /);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(rejections).toEqual([]);
    const after = await fetch(
      `http://127.0.0.1:${port}${PLACES_TILE_PATH}/10/113/600.mvt`,
      { headers: { authorization: "Bearer anything" } },
    );
    expect(after.status).toBe(200);
  });
});
