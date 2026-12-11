/**
 * `GET /tiles/places/{z}/{x}/{y}.mvt` (phase 5A MC-tiles, rulings L18, L29).
 *
 * The api holds no database, so a tile is drawn by `MapActor.tile` in
 * `services/actors` and this route only carries it: the viewer's JWT is
 * verified by the same context factory `/graphql` uses (a bearer header,
 * never a cookie: the browser reaches this through the Next route
 * `/api/tiles/...`, which turns the session cookie into the bearer), the
 * actor is one of the viewer's own tile shards (`mapTileActorId`, mapperf L4,
 * so one viewer's tiles do not queue behind each other), and the bytes go
 * back with `Cache-Control: private, max-age=60`, because a tile holds the
 * viewer's own places and bands. An empty tile is a 204. A filtered read
 * that ran past the actor's statement timeout comes back as an empty tile
 * with `filterTimeout` (FR-8): a 200 with no body, `x-map-filter-timeout: 1`
 * and `no-store`, so the client says "zoom in" and asks again next time.
 * Any other timeout (L5) is a 503 with `retry-after: 5`.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  isTileRequestError,
  MAP_FILTER_TIMEOUT_HEADER,
  MapActorDescriptor,
  mapTileActorId,
  PLACES_TILE_PATH,
  parsePlacesTileRequest,
  TILE_CACHE_CONTROL,
  TILE_CONTENT_TYPE,
} from "@cellar-assistant/contracts";
import { GraphQLError } from "graphql";
import type { ApiContext } from "./context.ts";
import { asActorError } from "./error-class.ts";
import { requestIdFor } from "./request-id.ts";
import { reportMasked } from "./telemetry-plugin.ts";

export type TilesDeps = {
  /** `buildApiContext` in production: the `/graphql` JWT check, verbatim. */
  readonly context: (request: Request) => Promise<ApiContext>;
};

const PREFIX = `${PLACES_TILE_PATH}/`;

/** Whether a request path is this route's (the query string aside). */
export const isTilesPath = (url: string | undefined): boolean =>
  url?.startsWith(PREFIX) ?? false;

const plain = (
  status: number,
  message: string,
  headers: Record<string, string> = {},
): Response =>
  new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", ...headers },
  });

const ACTOR_STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  VALIDATION: 400,
  CONFLICT: 409,
  BUDGET_EXCEEDED: 429,
};

/** `retry-after` on a timed-out tile (L5): the statement timeout, rounded up. */
const TILE_RETRY_AFTER_S = 5;

/** One tile request → one response. Never throws. */
export const servePlacesTile = async (
  request: Request,
  deps: TilesDeps,
): Promise<Response> => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return plain(405, "method not allowed", { allow: "GET, HEAD" });
  }
  const url = new URL(request.url);
  const args = parsePlacesTileRequest(
    url.pathname.slice(PREFIX.length),
    url.searchParams,
  );
  if (isTileRequestError(args)) return plain(400, args.error);

  let context: ApiContext;
  try {
    context = await deps.context(request);
  } catch (error) {
    if (error instanceof GraphQLError) {
      const http = error.extensions.http as
        | { status?: number; headers?: Record<string, string> }
        | undefined;
      return plain(http?.status ?? 401, error.message, http?.headers ?? {});
    }
    reportMasked({
      requestId: requestIdFor(request),
      operationName: "placesTile",
      error,
    });
    return plain(500, "unexpected error");
  }

  const viewerId = context.ctx.viewerId;
  if (viewerId === null) return plain(401, "sign in to browse the map");

  try {
    // Keyed by the viewer and the tile's shard, nothing else (§2.4, §7, L4).
    const tile = await context
      .actor(
        MapActorDescriptor,
        mapTileActorId(viewerId, args.z, args.x, args.y),
      )
      .tile(args);
    const headers = {
      "cache-control": TILE_CACHE_CONTROL,
      vary: "authorization",
    };
    if (tile.filterTimeout === true) {
      // FR-8: empty on purpose, never a 503, and never cached.
      return new Response(null, {
        status: 200,
        headers: {
          "cache-control": "no-store",
          vary: "authorization",
          "content-type": TILE_CONTENT_TYPE,
          "content-length": "0",
          [MAP_FILTER_TIMEOUT_HEADER]: "1",
        },
      });
    }
    if (tile.empty) return new Response(null, { status: 204, headers });
    const bytes = Buffer.from(tile.bytes, "base64");
    return new Response(request.method === "HEAD" ? null : bytes, {
      status: 200,
      headers: {
        ...headers,
        "content-type": TILE_CONTENT_TYPE,
        "content-length": String(bytes.length),
      },
    });
  } catch (error) {
    const actorError = asActorError(error);
    if (actorError !== null) {
      // L5: the read was cancelled at its statement timeout. Not the
      // viewer's fault and not a budget they spent: the server is busy.
      if (actorError.reason === "STATEMENT_TIMEOUT") {
        return plain(503, "the tile took too long to draw", {
          "retry-after": String(TILE_RETRY_AFTER_S),
        });
      }
      return plain(ACTOR_STATUS[actorError.code] ?? 500, actorError.message);
    }
    reportMasked({
      requestId: requestIdFor(request),
      operationName: "placesTile",
      error,
    });
    return plain(502, "the tile could not be drawn");
  }
};

/**
 * The origin every tile request is parsed against. Never the client's `Host`
 * header: a `Host` such as `x:99999` or `a b` makes `new Request` throw, and
 * nothing in this route reads the host anyway (F-9, C-2).
 */
const TILE_REQUEST_BASE = "http://api.internal";

const send = async (res: ServerResponse, response: Response): Promise<void> => {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  const body =
    response.body === null ? null : Buffer.from(await response.arrayBuffer());
  res.end(body);
};

/**
 * The node `http` bridge `createApiServer` mounts. Never rejects: whatever
 * throws becomes a 400 (a request that cannot be read) or a 500, so a request
 * cannot leave a rejection unhandled and take the process down.
 */
export const placesTileListener =
  (deps: TilesDeps) =>
  async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let request: Request;
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(name, value);
        else if (Array.isArray(value)) headers.set(name, value.join(", "));
      }
      request = new Request(new URL(req.url ?? "/", TILE_REQUEST_BASE), {
        method: req.method ?? "GET",
        headers,
      });
    } catch {
      await sendSafely(res, plain(400, "bad request"));
      return;
    }
    try {
      await send(res, await servePlacesTile(request, deps));
    } catch (error) {
      reportMasked({
        requestId: requestIdFor(request),
        operationName: "placesTile",
        error,
      });
      await sendSafely(res, plain(500, "unexpected error"));
    }
  };

/** `send`, for the error paths: a response already started is just ended. */
const sendSafely = async (
  res: ServerResponse,
  response: Response,
): Promise<void> => {
  try {
    if (res.headersSent) res.end();
    else await send(res, response);
  } catch {
    res.destroy();
  }
};
