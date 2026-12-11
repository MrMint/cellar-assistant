/**
 * The map's cluster index (mapperf P1, rulings L2, L13, L14).
 *
 * `MapIndexActor` (singleton key {@link MAP_INDEX_ACTOR_ID}) owns
 * `public.map_clusters` and `public.map_place_leaf`: a precomputed,
 * hierarchical, supercluster-style clustering of `map_points` for zooms
 * 0..17, so a places tile reads a handful of rows at any zoom. It is kept
 * current by `placesChanged`, which every `PlaceActor` write that can change
 * the shared map sends through the outbox, and re-normalised by a nightly
 * `rebuild` (armed by `MaintenanceActor`'s watchdog).
 *
 * The geometry helpers here are the one definition of "which tile holds a
 * mark" (L13), shared by the build (`services/actors/src/lib/map-index.ts`)
 * and the tile read, so a mark on a tile edge belongs to exactly one tile.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { Ctx } from "./ctx.ts";

export const MAP_INDEX_ACTOR_TYPE = "MapIndexActor";
/** The one key `MapIndexActor` answers to. */
export const MAP_INDEX_ACTOR_ID = "singleton";

/** Half the width of the EPSG:3857 world, in metres. */
export const WEB_MERCATOR_HALF_WORLD = 20037508.342789244;
/** The latitude EPSG:3857 stops at; a place beyond it is clamped to it. */
export const WEB_MERCATOR_MAX_LAT = 85.0511287798066;

/** The width of one z-tile in EPSG:3857 metres. */
export const tileWidth3857 = (z: number): number =>
  (2 * WEB_MERCATOR_HALF_WORLD) / 2 ** z;

/**
 * The XYZ tile at zoom `z` holding the EPSG:3857 point (x, y): column
 * `floor((x + R) / w)` from the west, row `floor((R - y) / w)` from the north,
 * each clamped into the zoom's range so the world's east and south edges
 * belong to the last tile rather than to a tile that does not exist (L13).
 */
export const tileOf3857 = (
  z: number,
  x: number,
  y: number,
): { readonly tx: number; readonly ty: number } => {
  const w = tileWidth3857(z);
  const last = 2 ** z - 1;
  const clamp = (v: number) => Math.min(last, Math.max(0, Math.floor(v)));
  return {
    tx: clamp((x + WEB_MERCATOR_HALF_WORLD) / w),
    ty: clamp((WEB_MERCATOR_HALF_WORLD - y) / w),
  };
};

/**
 * A place's position as the index clusters it: EPSG:3857, its latitude
 * clamped to ±{@link WEB_MERCATOR_MAX_LAT} first. `clamped` says whether it
 * had to be.
 */
export const project3857 = (
  lng: number,
  lat: number,
): { readonly x: number; readonly y: number; readonly clamped: boolean } => {
  const clamped = lat > WEB_MERCATOR_MAX_LAT || lat < -WEB_MERCATOR_MAX_LAT;
  const phi =
    (Math.max(-WEB_MERCATOR_MAX_LAT, Math.min(WEB_MERCATOR_MAX_LAT, lat)) *
      Math.PI) /
    180;
  return {
    x: (WEB_MERCATOR_HALF_WORLD * lng) / 180,
    y:
      WEB_MERCATOR_HALF_WORLD *
      (Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI),
    clamped,
  };
};

/** `placesChanged`'s payload: the places whose rows a committed write touched. */
export type PlacesChangedInput = {
  /** Place ids, any order, duplicates allowed. At-least-once: re-sending is harmless. */
  readonly ids: readonly string[];
};

export type PlacesChangedResult = {
  /** Distinct ids applied in this turn. */
  readonly applied: number;
  /** Ids handed to a follow-up delivery because one turn takes at most a slice. */
  readonly deferred: number;
};

export type MapIndexRebuildResult = {
  /** `started`: a build began in the background; `running`: one already was. */
  readonly status: "started" | "running";
  readonly buildId: string;
};

export type MapIndexStatus = {
  /**
   * `empty`: never built, so tiles take the live path (L14); `ready`: the
   * live index is complete. A running build does not change it.
   */
  readonly status: "empty" | "ready";
  /** Whether a rebuild is running now. */
  readonly building: boolean;
  readonly builtAt: string | null;
  /** Marks across all zooms in the live index. */
  readonly marks: number | null;
  /** The last build's wall time. */
  readonly ms: number | null;
  /** Places beyond ±85.05° clamped to the edge in the last build. */
  readonly clamped: number | null;
};

export type MapIndexActorInterface = {
  /**
   * Apply committed place writes to the live index (P1 "Change"): a place
   * that left `map_points` leaves its chain, one that joined or moved joins
   * the nearest mark within the radius at each zoom, a re-rated or renamed one
   * has its chain's best place recomputed. `system`/admin only; delivered by
   * the outbox.
   */
  placesChanged(
    ctx: Ctx,
    input: PlacesChangedInput,
  ): Promise<PlacesChangedResult>;
  /**
   * Rebuild the index from scratch into shadow tables and swap them in in one
   * transaction. Starts the build and returns; the build re-arms the nightly
   * cycle. `system`/admin only.
   */
  rebuild(
    ctx: Ctx,
    payload?: Record<string, unknown>,
  ): Promise<MapIndexRebuildResult>;
  /** The index's state. `system`/admin only. */
  status(ctx: Ctx): Promise<MapIndexStatus>;
};

export const MapIndexActorDescriptor: ActorDescriptor<MapIndexActorInterface> =
  {
    actorType: MAP_INDEX_ACTOR_TYPE,
    category: "entity",
    methods: {
      placesChanged: {},
      rebuild: {},
      status: {},
    },
  };
