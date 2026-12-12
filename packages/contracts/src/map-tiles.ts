/**
 * Places vector tiles and the "In view" list (phase 5A MC-tiles, rulings L18,
 * L29, L30, L31).
 *
 * `MapActor.tile` draws one tile of the `map_points` view (plus the viewer's
 * own unshared places) as Mapbox Vector Tile bytes; `MapActor.inView` lists and
 * counts the same places for a bounding box. Both go through one predicate
 * (`services/actors/src/lib/map-tiles.ts`), so the "In view" count equals the
 * sum of the cluster counts and points the tiles draw for that box.
 *
 * The browser fetches `/api/tiles/places/{z}/{x}/{y}.mvt` (the Next route,
 * cookie → bearer); the Next route forwards to the api's
 * `/tiles/places/{z}/{x}/{y}.mvt`, which verifies the JWT as `/graphql` does
 * and invokes the actor.
 */
import type { MapBounds, VisitStatusFilter } from "./search.ts";

export const PLACES_TILE_PATH = "/tiles/places";
export const TILE_CONTENT_TYPE = "application/vnd.mapbox-vector-tile";
/** Tiles are per viewer (own places, bands): never a shared cache (L18). */
export const TILE_CACHE_CONTROL = "private, max-age=60";

/** The two layers a places tile carries. */
export const PLACES_LAYER = "places";
export const CLUSTERS_LAYER = "clusters";
/**
 * L17/FR-6: from z13, the places a tile does not name, as one MultiPoint
 * feature with no properties (plain neutral dots, L18). Every place in the
 * tile is in `places` or here, exactly once.
 */
export const DOTS_LAYER = "dots";

/**
 * L19 (lead's stub for the fix round): dots are tinted by kind, so the `dots`
 * layer carries one MultiPoint per kind present in the tile, each with this
 * property: the kind's slot, `MAP_KINDS` order, `MAP_KINDS.length` for the rest
 * (the same slots as the index's `kinds`). fix-wire writes it; fix-marks draws it.
 */
export const DOTS_KIND_PROP = "k";
export type DotsFeatureProps = { readonly k: number };
/**
 * FR-6: from z13 a tile names at most this many places (the `places` layer,
 * best {@link PointPriority} first), plus every one of the viewer's own; the
 * rest are {@link DOTS_LAYER}. Measured 2026-12-11 on 7.17M places: the
 * densest Tokyo z13 tile (14,047 places) is 660 KB gzipped with every place
 * named, 39 KB with 250 named and the rest as dots.
 */
export const TILE_NAMED_POINTS_MAX = 250;
/** MVT extent: tile-local coordinates run 0..TILE_EXTENT. */
export const TILE_EXTENT = 4096;
/**
 * Clusters are drawn at this zoom and below; above it every place is its own
 * point (mapperf P1/L11). The cluster index (`map_clusters`) holds z 0..17.
 */
export const CLUSTER_MAX_ZOOM = 17;
/**
 * supercluster's rule: two marks nearer than this many CSS px, on a tile drawn
 * `MAP_TILE_PX` across, are one cluster. The index and the live path share it.
 */
export const CLUSTER_RADIUS_PX = 40;
/**
 * The deepest zoom the client asks the api for; past it MapLibre over-zooms
 * this one. One past `CLUSTER_MAX_ZOOM`, where every place is a point.
 */
export const PLACES_TILE_MAX_ZOOM = CLUSTER_MAX_ZOOM + 1;
/*
 * mapperf fix round, rulings L17/L18 (lead's stub: fix-index and fix-tiles build
 * against these; the old CLUSTER_MAX_ZOOM / CLUSTER_RADIUS_PX above go once
 * both have switched).
 */

/** L17: clusters at this zoom and below; from z13 every place is a point. */
export const MARKS_CLUSTER_MAX_ZOOM = 12;

/**
 * L17: the cluster radius at zoom `z`, CSS px on a `MAP_TILE_PX` tile. Few, big
 * clusters zoomed out ("zoom in or search"), thinning toward z12; 0 from z13.
 */
export function clusterRadiusPxAt(z: number): number {
  if (z > MARKS_CLUSTER_MAX_ZOOM) return 0;
  if (z <= 8) return 120;
  if (z <= 10) return 90;
  return 70;
}

/**
 * L18: the kinds a cluster counts, in this order (`map_clusters.kinds[i]`
 * counts places of `MAP_KINDS[i]`; a last slot counts the rest). The mapping
 * from a place's categories to a kind moves here from the client's
 * `kindOfCategory` (fix-tiles), so the index, the tiles and the pins agree.
 */
export const MAP_KINDS = [
  "food",
  "bar",
  "beer",
  "wine",
  "coffee",
  "shop",
  "hotel",
] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/**
 * F-24 / FR-8: every category the map knows, under its kind. The one
 * mapping the index (`map_clusters.kinds`), the tiles (a cluster's `lead`,
 * the kind chips' counts) and the client (pins, chips, counts) share. Moved
 * from the client's `core/map-places.ts` (Coffee / Bar / Food, and the Beer
 * and Wine chips' bars, which it took out of Bar) and
 * `config/kind-categories.ts` (the `_restaurant` subtypes), plus shop and
 * hotel, which the client had as "other". The slots are disjoint and cover
 * every chip (FR-8). The categories are prod's (7,173,575 Overture places,
 * 2026-12-10); `casino` and `music_venue` stay in the rest.
 */
export const MAP_KIND_CATEGORIES = {
  food: [
    "restaurant",
    "steakhouse",
    "food",
    "diner",
    "pizzeria",
    "bistro",
    "brasserie",
    "deli",
    "chinese_restaurant",
    "french_restaurant",
    "italian_restaurant",
    "japanese_restaurant",
    "mexican_restaurant",
    "sushi_restaurant",
    "thai_restaurant",
  ],
  bar: [
    "bar",
    "cocktail_bar",
    "pub",
    "lounge",
    "sports_bar",
    "gastropub",
    "distillery",
    "night_club",
    "speakeasy",
    "tapas_bar",
    "sake_bar",
    "izakaya",
    "whiskey_bar",
  ],
  beer: ["beer_bar", "beer_garden", "brewery", "brewpub", "taproom"],
  wine: ["wine_bar", "winery", "wine_tasting_room", "vineyard"],
  coffee: [
    "coffee_shop",
    "cafe",
    "coffee_roastery",
    "coffee_roaster",
    "tea_house",
    "bubble_tea",
    "bakery",
    "espresso_bar",
  ],
  shop: [
    "grocery_store",
    "supermarket",
    "specialty_grocery_store",
    "organic_grocery_store",
    "liquor_store",
    "beverage_store",
    "beer_wine_and_spirits",
    "wine_shop",
    "wine_wholesaler",
    "specialty_store",
    "tea_shop",
  ],
  hotel: ["hotel", "resort"],
} as const satisfies Readonly<Record<MapKind, readonly string[]>>;

const KIND_OF_CATEGORY: ReadonlyMap<string, MapKind> = new Map(
  MAP_KINDS.flatMap((kind) =>
    MAP_KIND_CATEGORIES[kind].map((category) => [category, kind] as const),
  ),
);

/**
 * F-24: a category's kind, or null for the rest. Any `_restaurant` category
 * is food, named in {@link MAP_KIND_CATEGORIES} or not.
 */
export function mapKindOf(category: string | null | undefined): MapKind | null {
  if (!category) return null;
  const kind = KIND_OF_CATEGORY.get(category);
  if (kind !== undefined) return kind;
  return category.endsWith("_restaurant") ? "food" : null;
}

/** A category's slot in `map_clusters.kinds`: its kind's index in {@link MAP_KINDS}, else the last (the rest). */
export function mapKindSlotOf(category: string | null | undefined): number {
  const kind = mapKindOf(category);
  return kind === null ? MAP_KINDS.length : MAP_KINDS.indexOf(kind);
}

/** L20: a kind leads a cluster's label only when it is at least this share of the cluster's places. */
export const KIND_LEAD_SHARE = 0.5;

/** L21: and only when its share there is at least this many times its share of all places. */
export const KIND_LEAD_FACTOR = 2;

/**
 * L20/L21: the kind that leads a cluster's label ("mostly coffee"), from its
 * `kinds` counts and the same counts over every place (`all`), both in
 * {@link MAP_KINDS} order with the rest last. A kind leads only when it is
 * both a majority, at least {@link KIND_LEAD_SHARE} of the cluster's places
 * (all slots, the rest included, make the whole), and unusual, its share of
 * the cluster at least {@link KIND_LEAD_FACTOR} times its share of all
 * places. The rest slot never leads. At an exact half each, the first in
 * `MAP_KINDS`. Undefined when none does, or either is empty.
 */
export function clusterLeadOf(
  kinds: readonly number[],
  all: readonly number[],
): MapKind | undefined {
  const total = kinds.reduce((sum, n) => sum + n, 0);
  const allTotal = all.reduce((sum, n) => sum + n, 0);
  if (total <= 0 || allTotal <= 0) return undefined;
  return MAP_KINDS.find((_, i) => {
    const share = (kinds[i] ?? 0) / total;
    const allShare = (all[i] ?? 0) / allTotal;
    return (
      share >= KIND_LEAD_SHARE &&
      allShare > 0 &&
      share >= KIND_LEAD_FACTOR * allShare
    );
  });
}

/**
 * L20: a cluster's area shows only where it tells neighbouring clusters
 * apart. Given the areas of a tile's clusters (null where a cluster carries
 * none), whether to keep them: false when every cluster that carries one
 * carries the same one (the 20 "Chicago" clusters at z12), true when they
 * differ (Tokyo's wards).
 */
export function areasTellApart(areas: readonly (string | null)[]): boolean {
  return new Set(areas.filter((a) => a !== null)).size > 1;
}

/** L18: a cluster this size or bigger carries no place name, only its count (and `lead` / `area`). */
export const CLUSTER_NAMED_MAX = 19;

/**
 * L17/L18: a cluster feature's properties from the fix round. `name` only when
 * `count <= CLUSTER_NAMED_MAX` (the best place: the viewer's ranked or listed
 * place first, then rated, then nearest the mark). `lead` per KIND_LEAD_SHARE and KIND_LEAD_FACTOR.
 * `area` when nearly all its places share a district the data names and the
 * tile's clusters do not all carry the same one (L20).
 */
export type ClusterMarkProps = {
  readonly id: string;
  readonly count: number;
  readonly name?: string;
  readonly lead?: MapKind;
  readonly area?: string;
  readonly band?: number;
  readonly rank?: number;
};

/**
 * L17: a point's draw priority, lower first: 0 the viewer's ranked or listed
 * place, 1 rated, 2 the rest. Within a priority: rating, then rating count.
 */
export type PointPriority = 0 | 1 | 2;

/**
 * A point's {@link PointPriority}: 0 when the place is on one of the viewer's
 * place lists (ranked, band 0 included) or is the viewer's own, 1 when rated,
 * else 2.
 */
export function pointPriorityOf(place: {
  readonly listed: boolean;
  readonly mine: boolean;
  readonly rating: number | null;
}): PointPriority {
  if (place.listed || place.mine) return 0;
  return place.rating === null ? 2 : 1;
}

/** Deepest zoom a tile request may name. */
export const TILE_MAX_ZOOM = 22;

/*
 * H5-197: the marks' sizes, shared by the client that draws them
 * (`map/maplibre/pin-draw.ts`) and the tile query that keeps them apart
 * (`services/actors/src/lib/map-tiles.ts`, F-207 / H5-188). CSS px.
 */

/** The side a tile is drawn at on screen. */
export const MAP_TILE_PX = 512;

/** CSS sizes of each mark (Map board § Components). */
export const MAP_PIN_SIZE = {
  /** The raised disc: 28 across, its glyph 16. */
  disc: 28,
  glyph: 16,
  /** A rank chip's height; its disc is 20 across, its glyph 12. */
  chip: 24,
  chipDisc: 20,
  chipGlyph: 12,
  /** A photo pin's photo, inside a 3 px band ring. */
  photo: 44,
  photoRing: 3,
  /** The rank chip under a photo. */
  photoChip: 18,
  /** How far the photo chip tucks up under the photo. */
  photoChipOverlap: 6,
  cluster: 34,
  clusterRing: 2.5,
  badge: 14,
} as const;

/** How far a photo pin's rank chip hangs below the photo: 12. */
export const MAP_PHOTO_CHIP_FOOT_PX =
  MAP_PIN_SIZE.photoChip - MAP_PIN_SIZE.photoChipOverlap;

/** Half a cluster disc: 17. */
export const MAP_DISC_RADIUS_PX = MAP_PIN_SIZE.cluster / 2;

/**
 * How far a place's pin reaches from its coordinate: a photo pin's radius plus
 * the rank chip's foot under it, the largest pin drawn (34).
 */
export const MAP_PIN_REACH_PX = MAP_PIN_SIZE.photo / 2 + MAP_PHOTO_CHIP_FOOT_PX;

/** The filters the map, its tiles and its "In view" list share. */
export type MapFilters = {
  /** `places.categories` values, already mapped from item types by the client. */
  readonly categories?: readonly string[] | null;
  /**
   * FR-8: the kind chips, as {@link MAP_KINDS}. A place passes by its primary
   * category's kind (`mapKindOf`), the kind its pin shows. At z ≤ 12 alone,
   * a tile reads them from the index's `kinds` counts.
   */
  readonly kinds?: readonly MapKind[] | null;
  readonly minRating?: number | null;
  /** As the client supplied them; reduced by the privacy gate (L31). */
  readonly tierListIds?: readonly string[] | null;
  readonly visitStatus?: VisitStatusFilter | null;
};

export type PlacesTileArgs = MapFilters & {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  /**
   * The list the map was opened from (`/map?list=`) or the one list a
   * `tierListIds` filter names (H5-24): the pins' `rank` and `band` are read
   * on it when it is one of the viewer's own place lists, as the place card
   * reads them (`PlaceCardArgs.fromListId`). Not a filter. Absent, the rank
   * is on the viewer's biggest place list holding the place.
   */
  readonly fromListId?: string | null;
};

export type PlacesTileDto = {
  /** The MVT bytes, base64 (actor invocation carries JSON). */
  readonly bytes: string;
  readonly empty: boolean;
  /**
   * FR-8: a filtered tile whose read ran past the statement timeout is empty
   * rather than an error; the tile route answers it with
   * {@link MAP_FILTER_TIMEOUT_HEADER}, and the client says "zoom in".
   */
  readonly filterTimeout?: boolean;
};

/** FR-8: the header on a filtered tile that timed out (empty, never a 503). */
export const MAP_FILTER_TIMEOUT_HEADER = "x-map-filter-timeout";

export type MapInViewInput = {
  readonly bounds: MapBounds;
  readonly filters?: MapFilters | null;
};

/**
 * `MapActor.ranks` (H5-90 / F-148): the viewer's rank for each place asked,
 * on the pins' rule (`ranksSql`): `fromListId` when it is one of the viewer's
 * own place lists holding the place, else their biggest. Nobody else's list
 * ever ranks a place. At most {@link MAP_RANKS_MAX_IDS} ids per call.
 */
export type MapRanksInput = {
  readonly placeIds: readonly string[];
  readonly fromListId?: string | null;
};

/** How many place ids one `MapActor.ranks` call may ask about. */
export const MAP_RANKS_MAX_IDS = 200;

/**
 * `MapActor.towns` (H5-156 / F-144): the places on the viewer's chosen lists
 * (`tierListIds`, through the privacy gate), wherever they are, each with its
 * town, for the map's town chips. No lists reads nothing.
 */
export type MapTownsInput = {
  readonly tierListIds: readonly string[];
};

/** How many lists one `MapActor.towns` call may name. */
export const MAP_TOWNS_MAX_LISTS = 50;

/** The most rows one `MapActor.towns` call answers. */
export const MAP_TOWN_POINTS_CAP = 2000;

export type MapTownPoint = {
  readonly placeId: string;
  readonly lng: number;
  readonly lat: number;
  /** `places.locality`; null when the place has none. */
  readonly town: string | null;
  /** `places.primary_category` and `categories`, for the kind chips. */
  readonly primaryCategory: string | null;
  readonly categories: readonly string[];
};

/** One ranked place; a place on none of the viewer's lists has no row. */
export type MapPlaceRank = {
  readonly placeId: string;
  /** 1-based, band desc then position, on `listId`. */
  readonly rank: number;
  /** The band on `fromListId` when honoured, else the best across the viewer's lists. */
  readonly band: number;
  readonly listId: string;
  readonly listName: string;
  /** How many entries `listId` holds. */
  readonly of: number;
  /** F-5: when the place joined `listId` (its entry's `created_at`), ISO. */
  readonly addedAt: string | null;
};

/**
 * A `places` point feature's properties. `band` is the viewer's own best band
 * (0–5) across the tier lists they created, or the band on the list a
 * one-list `tierListIds` filter names when that list is the viewer's own.
 * `rank` is the place's 1-based rank (band desc, then position) on that same
 * list, else on the viewer's biggest place list holding it (O-2, L32); both
 * are absent for a place on none of the viewer's lists. `mine` is a place the viewer
 * created. `reviewStatus` is `approved` except on the viewer's own places
 * under review, which are always points, never folded into a cluster. A null
 * property is absent from the feature (MVT has no null). `prio` is the
 * point's {@link PointPriority} (L17: the order pins and names draw in).
 * From z13 every place in the tile is a point (L17); band 0 carries its rank
 * like any other band (FR-2).
 */
export type PlacePointProps = {
  readonly id: string;
  readonly name: string;
  readonly kind?: string;
  readonly band?: number;
  readonly rank?: number;
  readonly rating?: number;
  readonly ratingCount: number;
  readonly photoId?: string;
  readonly mine: boolean;
  readonly reviewStatus: string;
  readonly prio: PointPriority;
};

/**
 * A `clusters` feature's properties (z ≤ `MARKS_CLUSTER_MAX_ZOOM`): the
 * fix round's {@link ClusterMarkProps}. `id` is unique across tiles. `name`
 * only up to `CLUSTER_NAMED_MAX` places: the viewer's best-ranked place, else
 * the best place. `band` is the best band among the places it holds and
 * `rank` that best place's rank, both absent when none of them is on the
 * viewer's lists; band 0 carries its rank too (FR-2).
 */
export type ClusterProps = ClusterMarkProps;

/* -------------------------------------------------------------------------- */
/* The request                                                                 */
/* -------------------------------------------------------------------------- */

const TILE_PATH_RE = /^(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.mvt$/;

export type TileRequestError = { readonly error: string };

const isVisitStatus = (value: string): value is VisitStatusFilter =>
  value === "visited" || value === "unvisited";

const list = (value: string | null): readonly string[] | null => {
  if (value === null) return null;
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.length === 0 ? null : parts;
};

/**
 * `{z}/{x}/{y}.mvt` plus the query string → the actor's arguments, or the
 * reason they are refused. `categories` and `tierListIds` are comma-separated,
 * `minRating` a number, `visitStatus` `visited` / `unvisited` (either case),
 * `fromListId` one uuid.
 */
export const parsePlacesTileRequest = (
  tilePath: string,
  query: URLSearchParams,
): PlacesTileArgs | TileRequestError => {
  const match = TILE_PATH_RE.exec(tilePath);
  if (match === null) return { error: "expected {z}/{x}/{y}.mvt" };
  const z = Number(match[1]);
  const x = Number(match[2]);
  const y = Number(match[3]);
  if (z > TILE_MAX_ZOOM) {
    return { error: `zoom must be at most ${TILE_MAX_ZOOM}` };
  }
  const side = 2 ** z;
  if (x >= side || y >= side) {
    return { error: `tile ${z}/${x}/${y} does not exist` };
  }
  const rating = query.get("minRating");
  let minRating: number | null = null;
  if (rating !== null && rating !== "") {
    minRating = Number(rating);
    if (!Number.isFinite(minRating)) {
      return { error: "minRating must be a number" };
    }
  }
  const visit = query.get("visitStatus");
  let visitStatus: VisitStatusFilter | null = null;
  if (visit !== null && visit !== "") {
    const lower = visit.toLowerCase();
    if (!isVisitStatus(lower)) {
      return { error: "visitStatus must be visited or unvisited" };
    }
    visitStatus = lower;
  }
  const tierListIds = list(query.get("tierListIds"));
  if (malformedTierListId(tierListIds) !== null) {
    return { error: "tierListIds must be uuids" };
  }
  const kinds = list(query.get("kinds"));
  const unknownKind = kinds?.find(
    (kind) => !(MAP_KINDS as readonly string[]).includes(kind),
  );
  if (unknownKind !== undefined) {
    return { error: `kinds must be among ${MAP_KINDS.join(", ")}` };
  }
  const from = query.get("fromListId")?.trim() ?? "";
  if (from !== "" && !UUID_PATTERN.test(from)) {
    return { error: "fromListId must be a uuid" };
  }
  return {
    z,
    x,
    y,
    categories: list(query.get("categories")),
    minRating,
    tierListIds,
    visitStatus,
    ...(from !== "" ? { fromListId: from } : {}),
    // Only when sent, so a request without chips parses as it always has.
    ...(kinds === null
      ? {}
      : { kinds: Array.from(new Set(kinds as MapKind[])).sort() }),
  };
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The first `tierListIds` entry that is not a uuid, or null. The gate puts the
 * ids straight into `inArray(tier_lists.id, …)`, where a malformed one is a
 * Postgres 22P02 and an unexpected 502, so the tile route and `mapInView` /
 * `mapBrowse` refuse it at the edge instead (F-11, C-4).
 */
export const malformedTierListId = (
  ids: readonly string[] | null | undefined,
): string | null => ids?.find((id) => !UUID_PATTERN.test(id)) ?? null;

export const isTileRequestError = (
  value: PlacesTileArgs | TileRequestError,
): value is TileRequestError => "error" in value;

/** A tile's WGS-84 bounds (web-mercator tile scheme, y down from the north). */
export const tileBounds = (z: number, x: number, y: number): MapBounds => {
  const side = 2 ** z;
  const lng = (col: number) => (col / side) * 360 - 180;
  const lat = (row: number) => {
    const n = Math.PI - (2 * Math.PI * row) / side;
    return (180 / Math.PI) * Math.atan(Math.sinh(n));
  };
  return { west: lng(x), south: lat(y + 1), east: lng(x + 1), north: lat(y) };
};
