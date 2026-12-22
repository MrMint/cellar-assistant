/**
 * View actors (migration plan §2.4; workstream C2).
 *
 * The sixth actor category, and the only one invented for a *screen* rather
 * than for a piece of the domain. Two of them:
 *
 * | Actor | Serves |
 * |---|---|
 * | `MapActor(viewerId)` | `/map` viewport browse |
 * | `RankingsActor(viewerId)` | `/rankings` |
 * | `BarActor(viewerId)` | `/recipes/bar`, recipe availability, "Cocktails with this" |
 *
 * Both write nothing (§1.1), both are keyed by the viewer, and both return a
 * projection shaped like the screen instead of like a table.
 *
 * ## Keyed by the viewer is not the same as authorized
 *
 * The key is an *address*, not a credential — nothing about Dapr stops one
 * viewer's request being routed to `MapActor(someone-else)`. So the actor id
 * being a user id buys exactly one thing: cache isolation. Every turn still
 * checks `ctx` (§1.5, added after C1 shipped a warm activation that served an
 * anonymous caller), and `ViewActorBase` in `services/actors` refuses any call
 * whose `ctx.viewerId` is not the actor's own id.
 *
 * ## What a view actor may hold between turns
 *
 * §1.1's table says "screen-shaped projection", and §1.3 (added by B6 after it
 * failed in production) says an actor may cache only the tables it *writes*. A
 * view actor writes nothing, so those two rules only agree under one reading:
 * the projection is a **paging buffer**, not a read cache. A fresh request
 * always re-queries; the held projection is reused only to continue a page-walk
 * the same activation started, which is what makes an offset cursor mean
 * anything at all (`page.ts`). See `services/actors/src/lib/view-actor-base.ts`.
 *
 * ## The two live authorization gaps this file is shaped around
 *
 * `target-stack.md` §7 names both:
 *
 *  1. `search_places_adaptive_cluster` reads `tier_list_items` in a
 *     `SECURITY INVOKER` function, so tier-list privacy is not enforced on the
 *     map. Closed by C1 in `lib/tier-list-visibility.ts` +
 *     `lib/place-search-sql.ts`; `MapActor` inherits that gate and is
 *     statically forbidden from calling the SQL itself.
 *  2. The `item_scores` native query takes the reviewer list from the client,
 *     so any user can compute rankings over any reviewer set. Closed here, in
 *     the *contract*: `RankingsInput` has no uuid-array field. The client names
 *     a `RankingScope`; the ids are resolved inside the actor from `ctx` and
 *     the viewer's own `friends` rows. There is nothing to smuggle.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { BarInventory, BarKind, RecipeMakeability } from "./bar.ts";
import type { Ctx } from "./ctx.ts";
import type { ItemRef, ItemType } from "./items.ts";
import type {
  MapInViewInput,
  MapKind,
  MapPlaceRank,
  MapRanksInput,
  MapTownPoint,
  MapTownsInput,
  PlacesTileArgs,
  PlacesTileDto,
} from "./map-tiles.ts";
import type { Page, PageArgs } from "./page.ts";
import type { LngLat, PlaceReviewStatus } from "./places.ts";
import type { MapBounds, VisitStatusFilter } from "./search.ts";

/* -------------------------------------------------------------------------- */
/* MapActor                                                                    */
/* -------------------------------------------------------------------------- */

/** `search_places_adaptive_cluster`'s own `result_limit` default. */
export const MAP_RESULT_CAP = 500;

/**
 * What `/map` asks for when it browses a viewport.
 *
 * `tierListIds` are the ids **as the client supplied them**, exactly like
 * `PlaceSearchInput.tierListIds`: the actor reduces them to what the viewer may
 * see before any of them reach SQL. There is deliberately no `filterUserId` —
 * the visit filter reads `ctx.viewerId`'s interactions and nobody else's, which
 * is the second half of the map gap (`lib/place-search-sql.ts`).
 */
export type MapBrowseInput = {
  readonly bounds: MapBounds;
  /** `places.categories` values, already mapped from item types by the client. */
  readonly categories?: readonly string[] | null;
  /**
   * FR-8 (C2-6): the kind chips. A place passes by its primary category's
   * kind (`mapKindOf`), as the tiles' and In view's `kinds` do.
   */
  readonly kinds?: readonly MapKind[] | null;
  readonly minRating?: number | null;
  readonly visitStatus?: VisitStatusFilter | null;
  readonly tierListIds?: readonly string[] | null;
  readonly limit?: number | null;
};

/**
 * One marker.
 *
 * **This is the reduced projection §2.4 asks for, and every field earns its
 * place in a renderer.** `search_places_adaptive_cluster` returns 27 columns;
 * the browse path renders nine of them, plus three F-82 reads for the
 * owner's pin layer (`ratingCount`, `myBand`, `photoFileId`):
 *
 * - `placeId`, `name`, `location` — the feature's id, label and geometry;
 * - `primaryCategory` — `categoryToIcon()`, the marker's glyph;
 * - `categories` — `calculateItemTypeMatches()`, the marker's colour;
 * - `rating`, `confidence`, `isVerified` — `calculateOverallQuality()`, the
 *   marker's size and opacity.
 *
 * Everything else the SQL returns is dropped: `street_address`, `locality`,
 * `region`, `postcode`, `country_code`, `phone`, `website`, `email`, `hours`,
 * `price_level`, `cluster_bounds`, `viewport_area_km2`,
 * `density_per_km2`, `clustering_applied`. The address and contact block is
 * read by the place drawer, which fetches the place by id (`PlaceActor.get`);
 * the three clustering diagnostics are read by nothing at all.
 */
export type MapPlace = {
  readonly kind: "place";
  readonly placeId: string;
  readonly name: string;
  readonly location: LngLat | null;
  readonly primaryCategory: string | null;
  readonly categories: readonly string[];
  readonly rating: number | null;
  readonly confidence: number | null;
  readonly isVerified: boolean | null;
  /**
   * X27: `approved` for every shared marker. `pending` / `rejected` appear
   * only on their creator's own map — drawn as their own markers, never
   * folded into a cluster — so "Under review" stays visible at any zoom.
   */
  readonly reviewStatus: PlaceReviewStatus;
  /**
   * F-82 (the owner's pin layer). Optional only so marker fixtures written
   * before it stay valid; `MapActor` always sets all three.
   * `places.review_count`: how many ratings
   * `rating` stands on — `0` when none.
   */
  readonly ratingCount?: number;
  /**
   * F-82: the viewer's own best band (0–5) for this place across every tier
   * list they created, or null when it is on none of theirs (and always for
   * an anonymous viewer). Another person's band never reaches this field.
   */
  readonly myBand?: number | null;
  /**
   * F-82: the place's first mirrored Google photo (lowest `display_order`
   * with stored bytes), as a `FileActor` id — the API resolves it to a URL.
   */
  readonly photoFileId?: string | null;
  /**
   * MAP-3: true when Google says the place closed for good, false when it says
   * anything else, null when nothing is known. Null is never "open".
   */
  readonly closedPermanently?: boolean | null;
};

/** One cluster bubble: a position and a count, and nothing else is drawn. */
export type MapCluster = {
  readonly kind: "cluster";
  readonly clusterId: number;
  readonly count: number;
  readonly center: LngLat | null;
};

export type MapEntry = MapPlace | MapCluster;

export const isMapCluster = (entry: MapEntry): entry is MapCluster =>
  entry.kind === "cluster";

export type MapActorInterface = {
  browse(
    ctx: Ctx,
    input: MapBrowseInput,
    page: PageArgs,
  ): Promise<Page<MapEntry>>;
  all(ctx: Ctx, input: MapBrowseInput): Promise<readonly MapEntry[]>;
  /**
   * MC-tiles: one vector tile of the places the viewer may see, clustered at
   * `CLUSTER_MAX_ZOOM` and below. Cluster counts are exact. Called on
   * `mapTileActorId(viewer, z, x, y)`, never the viewer's own id (L4).
   */
  tile(ctx: Ctx, args: PlacesTileArgs): Promise<PlacesTileDto>;
  /**
   * MC-tiles (L30): the "In view" rows and count for a box, from the same
   * predicate as `tile`, so `total` equals what the tiles draw there.
   */
  inView(
    ctx: Ctx,
    input: MapInViewInput,
    page: PageArgs,
  ): Promise<MapInViewPage>;
  /**
   * H5-90 / F-148: the viewer's rank for each place asked, on the pins' rule
   * (the same `ranksSql`), with no cap on list count or list length.
   */
  ranks(ctx: Ctx, input: MapRanksInput): Promise<readonly MapPlaceRank[]>;
  /**
   * H5-156 / F-144: the places on the viewer's chosen lists, wherever they
   * are, with their towns (the map's town chips). At most
   * `MAP_TOWN_POINTS_CAP` rows; no lists reads nothing.
   */
  towns(ctx: Ctx, input: MapTownsInput): Promise<readonly MapTownPoint[]>;
};

/** `inView`'s page: `total` is always counted (the drawer shows it). */
export type MapInViewPage = Page<MapPlace> & { readonly total: number };

export const MapActorDescriptor: ActorDescriptor<MapActorInterface> = {
  actorType: "MapActor",
  category: "view",
  methods: {
    browse: {},
    all: {},
    tile: {},
    inView: {},
    ranks: {},
    towns: {},
  },
};

/* -------------------------------------------------------------------------- */
/* RankingsActor                                                               */
/* -------------------------------------------------------------------------- */

/** `item_scores`' `limit: 200`, preserved (§2.4 "top 200 by score then count"). */
export const RANKINGS_RESULT_CAP = 200;

/**
 * Who the average is taken over. **The whole of the fix for §7's `item_scores`
 * hole is that this is an enum and not an array of user ids.**
 *
 * The four values are exactly the four states `RankingsFilter` can be in today
 * (a two-button toggle group), so nothing the UI can express is lost:
 *
 * | Toggles | Scope |
 * |---|---|
 * | neither | `EVERYONE` |
 * | "Your Scores" | `ME` |
 * | "Friends Scores" | `FRIENDS` |
 * | both | `ME_AND_FRIENDS` |
 *
 * One behaviour deliberately does **not** carry over. Today the client builds
 * a reviewer array and an *empty* array means "no filter", so choosing
 * "Friends Scores" with no friends silently returns the global rankings —
 * a denied filter widening the answer, the same trap `resolveTierListFilter`
 * guards on the map. `FRIENDS` with no friends returns nothing.
 */
export const RANKING_SCOPES = [
  "EVERYONE",
  "ME",
  "FRIENDS",
  "ME_AND_FRIENDS",
] as const;

export type RankingScope = (typeof RANKING_SCOPES)[number];

export const isRankingScope = (value: string): value is RankingScope =>
  (RANKING_SCOPES as readonly string[]).includes(value);

export type RankingsInput = {
  readonly scope: RankingScope;
  /** `where: { type: { _in: … } }` on the old query. Null/empty = every type. */
  readonly types?: readonly ItemType[] | null;
};

/**
 * One ranked item: a typed `Item` ref plus the two aggregates.
 *
 * §2.2/Q4's rule — ids for owned lists, projections for high-cardinality
 * catalog lists — cuts this way round: the *ranking* is the projection, and the
 * item behind it is an id that Pothos dataloads through `ItemActor`. The old
 * query inlined name, vintage, brand, images, favourite count and "have I
 * reviewed this" per row through six fragments; none of that is ranking data.
 */
export type RankingEntry = {
  readonly item: ItemRef;
  /** `AVG(score)`. `item_reviews.score` is a half-star scale, 0.5–5. */
  readonly score: number;
  /** `COUNT(*)`. */
  readonly reviewCount: number;
};

export type RankingsActorInterface = {
  results(
    ctx: Ctx,
    input: RankingsInput,
    page: PageArgs,
  ): Promise<Page<RankingEntry>>;
  all(ctx: Ctx, input: RankingsInput): Promise<readonly RankingEntry[]>;
};

export const RankingsActorDescriptor: ActorDescriptor<RankingsActorInterface> =
  {
    actorType: "RankingsActor",
    category: "view",
    methods: {
      results: {},
      all: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* Keys                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * A view actor's id **is** the viewer id (§1.1 "keyed by: viewer id"), except
 * a map tile's, which adds a shard ({@link mapTileActorId}, mapperf L4).
 *
 * Trivial, and deliberately still a function: `services/api` must not concatenate
 * an actor id by hand, and having one builder is what lets the actor assert
 * `this.key === ctx.viewerId` without the two sides drifting. An anonymous
 * viewer has no view actor to address at all, which is why the argument is
 * non-nullable — the refusal happens in the resolver, before addressing.
 */
export const mapActorId = (viewerId: string): string => viewerId;

/**
 * mapperf L4: how many `MapActor`s one viewer's tiles spread over. A map view
 * asks for its tiles six or so at a time; with one actor per viewer they
 * queued behind each other (Dapr turns are not reentrant).
 */
export const MAP_TILE_SHARDS = 8;

/**
 * The `MapActor` a tile is drawn by: the viewer's id plus a shard taken from
 * the tile's position, `(x mod 4) + 4 · (y mod 2)`, so any 4 × 2 block of
 * neighbouring tiles (a phone's screen is at most 2 × 3) lands on eight
 * different actors (spec-gap 12; a hash collides 92 % of the time for six).
 * `inView`, `towns`, `ranks`, `browse` and `all` stay on {@link mapActorId}.
 */
export const mapTileActorId = (
  viewerId: string,
  _z: number,
  x: number,
  y: number,
): string => `${viewerId}:t${(x % 4) + 4 * (y % 2)}`;

/**
 * Whether `key` is one of `viewerId`'s `MapActor` ids: their own
 * ({@link mapActorId}) or one of their tile shards ({@link mapTileActorId}).
 * The actor refuses any caller for whom this is false.
 */
export const isMapActorIdOf = (viewerId: string, key: string): boolean => {
  if (key === mapActorId(viewerId)) return true;
  const prefix = `${viewerId}:t`;
  if (!key.startsWith(prefix)) return false;
  const shard = key.slice(prefix.length);
  return /^\d$/.test(shard) && Number(shard) < MAP_TILE_SHARDS;
};
export const rankingsActorId = (viewerId: string): string => viewerId;

/* -------------------------------------------------------------------------- */
/* BarActor (X14, D9, D18/G29, D23)                                            */
/* -------------------------------------------------------------------------- */

/**
 * How many cocktail recipes one What-can-I-make scan reads, newest first.
 * Availability is computed in memory over every ingredient of every scanned
 * recipe (`recipeMakeability`), so this bounds one turn's work. Past it the
 * screen says how many it looked at rather than pretending it saw them all.
 */
export const BAR_RECIPE_SCAN_CAP = 1_000;

/** Rows per section of What can I make, and per item page. */
export const BAR_MATCH_LIMIT_DEFAULT = 50;
export const BAR_MATCH_LIMIT_MAX = 200;

/** One recipe, judged against the viewer's bar. */
export type BarRecipeMatch = {
  readonly recipeId: string;
  readonly recipeGroupId: string | null;
  readonly name: string;
  readonly makeability: RecipeMakeability;
};

export type WhatCanIMakeInput = {
  /** Rows per section; defaults to {@link BAR_MATCH_LIMIT_DEFAULT}. */
  readonly limit?: number | null;
};

/**
 * G29: the two sections, one recipe per group (the version closest to
 * makeable, the group's canonical on a tie), most makeable first.
 */
export type WhatCanIMakeDto = {
  readonly makeNow: readonly BarRecipeMatch[];
  readonly oneAway: readonly BarRecipeMatch[];
  readonly makeNowCount: number;
  readonly oneAwayCount: number;
  /** Bottles still in the viewer's own cellars, and pantry toggles on. */
  readonly bottleCount: number;
  readonly pantryCount: number;
  /** Cocktail recipes looked at (≤ {@link BAR_RECIPE_SCAN_CAP}). */
  readonly scanned: number;
};

/** "Cocktails with this" / "Use it up" for one item page. */
export type ItemCocktailsDto = {
  /** What a bottle of this item answers as; `null` when nothing can say. */
  readonly kind: BarKind | null;
  /**
   * The viewer has an opened, unfinished bottle of this exact item — the
   * section reads "Use it up" instead of "Cocktails with this".
   */
  readonly useItUp: boolean;
  readonly recipes: readonly BarRecipeMatch[];
  readonly total: number;
};

export type BarActorInterface = {
  /** The viewer's own bottles (owned and co-owned cellars) and pantry. */
  inventory(ctx: Ctx): Promise<BarInventory>;
  whatCanIMake(ctx: Ctx, input: WhatCanIMakeInput): Promise<WhatCanIMakeDto>;
  /**
   * Cocktails that use this item, or any bottle of its kind (a bourbon page
   * lists recipes asking for "bourbon" and for "whiskey"), each judged
   * against the viewer's bar.
   */
  cocktailsFor(ctx: Ctx, ref: ItemRef): Promise<ItemCocktailsDto>;
};

export const BarActorDescriptor: ActorDescriptor<BarActorInterface> = {
  actorType: "BarActor",
  category: "view",
  methods: {
    inventory: {},
    whatCanIMake: {},
    cocktailsFor: {},
  },
};

/** Like every view actor, keyed by the viewer (see `mapActorId`). */
export const barActorId = (viewerId: string): string => viewerId;
