/**
 * Every public HTTP route the api serves, as one list.
 *
 * `yoga.ts` dispatches from these, and production's nginx edge forwards only
 * the paths in the api's `VIRTUAL_PATH` (`infra/docker-compose.prod.yml`).
 * `scripts/deploy/check-edge-routes.mjs` imports this list and fails when the
 * edge forwards a path that is not here, or leaves out one that is: phase 5A
 * added the places tiles here and not there, and the production map was empty.
 * A new route goes in this list first; the check then names the edge change.
 *
 * Kept free of runtime imports beyond `@cellar-assistant/contracts/map-tiles`
 * (itself import-free at runtime), so that check can load it under plain Node
 * with no install.
 *
 * Templates: `{name}` stands for one path segment of decimal digits.
 */
import { PLACES_TILE_PATH } from "@cellar-assistant/contracts/map-tiles";

export const API_ROUTES = {
  /** Yoga's endpoint. */
  graphql: "/graphql",
  /** The liveness probe, answered before Yoga. */
  healthz: "/healthz",
  /** MC-tiles (L18): `tiles.ts`, behind the `/graphql` JWT check. */
  placesTile: `${PLACES_TILE_PATH}/{z}/{x}/{y}.mvt`,
} as const;

export type ApiRouteName = keyof typeof API_ROUTES;
