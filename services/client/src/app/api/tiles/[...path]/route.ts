import { proxyTileRequest } from "../proxy-tile.ts";

/**
 * `/api/tiles/places/{z}/{x}/{y}.mvt`: the browser's way to the api's vector
 * tiles (MC-tiles, L29). Cookie → bearer in `../proxy-tile.ts`.
 */
export const GET = (request: Request): Promise<Response> =>
  proxyTileRequest(request);
