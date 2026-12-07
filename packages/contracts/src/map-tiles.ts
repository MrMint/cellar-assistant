/**
 * Places vector tiles (phase 5A MC-tiles, ruling L18). Lead stub: types only;
 * stream `mapbe` implements `MapActor.tile` and the api route.
 */
export const PLACES_TILE_PATH = "/tiles/places";
export const TILE_CONTENT_TYPE = "application/vnd.mapbox-vector-tile";

export type PlacesTileArgs = {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly categories?: readonly string[] | null;
  readonly minRating?: number | null;
  readonly tierListIds?: readonly string[] | null;
  readonly visitStatus?: string | null;
};

export type PlacesTileDto = {
  /** The MVT bytes, base64 (actor invocation carries JSON). */
  readonly bytes: string;
  readonly empty: boolean;
};
