/**
 * `Query.mapBrowse` — C2's `MapActor`, given a door (A7f).
 *
 * ## Why this file did not exist until now
 *
 * A7 wrote the API skeleton before C2 built `MapActor`, and nothing came back
 * to wire it in. The visible consequence on `/map` was that `placeSearch` was
 * the *only* viewport field in the schema and its `query: String!` is
 * required — so the map had **no unfiltered browse and no clusters at all**.
 * Panning to a city and seeing what is there was unexpressible. That is D5's
 * single biggest gap and this field is the whole of the fix.
 *
 * `mapBrowse` is the browse; `placeSearch` stays the *search*. They are two
 * different questions ("what is in this box" vs "where is the thing I typed")
 * backed by two different SQL functions (`search_places_adaptive_cluster` vs
 * `search_places_hybrid`), and only the browse clusters.
 *
 * ## The projection is exactly C2's, and it is not widened here
 *
 * `MapPlace` is thirteen fields (F-82 added three) and `MapCluster` is three, and
 * `packages/contracts/src/views.ts` justifies each one against a renderer:
 * `primaryCategory` picks the marker glyph, `categories` (plural — it is the
 * whole array, not the primary repeated) drives `calculateItemTypeMatches`,
 * and `rating`/`confidence`/`isVerified` are the three inputs to
 * `calculateOverallQuality`, which decides a marker's size and opacity.
 *
 * The 18 columns the SQL also returns are deliberately absent. The address and
 * contact block belongs to the place drawer, which fetches by id through
 * `Query.place`; the three clustering diagnostics (`viewport_area_km2`,
 * `density_per_km2`, `clustering_applied`) are read by nothing. There is
 * therefore no `place: Place` link on `MapPlace` either — a marker layer draws
 * 500 features and must not be able to trigger 500 entity loads.
 *
 * ## Whose map it is, is not an argument
 *
 * A view actor is keyed by viewer id, and §1.5/C2's rule is that **the key is
 * an address, not a credential**: `ViewActorBase#requireViewerKey` refuses any
 * call whose `ctx.viewerId` is not the actor's own id, on every turn, before
 * the projection — including an `admin`, because §1.6's bypass is about seeing
 * rows a policy would hide, not about becoming somebody else.
 *
 * This resolver is the other half. It addresses `mapActorId(viewerId)` and
 * there is **no argument anywhere on this field from which a viewer could be
 * taken** — no `userId`, no `asUser`, no `filterUserId`. The visit filter reads
 * the viewer's own `user_place_interactions` and nobody else's, which closes
 * the half of target-stack §7 where today's client passes `userId` as a query
 * variable and can ask "which of these has *Bob* visited". An anonymous
 * request is refused here, before addressing, because `mapActorId` has no
 * meaningful argument to take.
 *
 * `tierListIds` *is* accepted from the client, for the same reason
 * `place-search.ts` accepts it: the client is allowed to ask, and the actor
 * decides. `resolveTierListFilter` reduces the ids to the ones the viewer may
 * see before any of them reach SQL, and a filter that resolves to nothing
 * returns an empty page rather than silently widening to the whole viewport.
 */
import type {
  FileDto,
  MapCluster,
  MapKind,
  MapPlace,
  MapPlaceRank,
  MapTownPoint,
} from "@cellar-assistant/contracts";
import {
  FileActorDescriptor,
  ForbiddenError,
  isMapCluster,
  MAP_RESULT_CAP,
  MAP_TOWN_POINTS_CAP,
  MapActorDescriptor,
  malformedTierListId,
  mapActorId,
  ValidationError,
} from "@cellar-assistant/contracts";
import type { ApiContext } from "../context.ts";
import { MAX_PLACE_RANK_IDS, MAX_TOWN_TIER_LIST_IDS } from "../limits.ts";
import { builder } from "./builder.ts";
import { FileType } from "./file.ts";
import { connectionFromPage, toPageArgs } from "./pagination.ts";
import { LngLatType, PlaceReviewStatusEnum, reviewStatusOut } from "./place.ts";
import { MapBoundsInput, VisitStatusEnum } from "./place-search.ts";

/* -------------------------------------------------------------------------- */
/* The two marker shapes                                                       */
/* -------------------------------------------------------------------------- */

const MapPlaceType = builder.objectRef<MapPlace>("MapPlace").implement({
  description:
    "One place marker. Thirteen fields, every one of them read by the marker " +
    "renderer (§2.4); the address and contact block lives on `Place` and is " +
    "fetched by id when the drawer opens.",
  fields: (t) => ({
    id: t.exposeID("placeId", {
      description: "`places.id`. Pass to `place(id:)` for the full row.",
    }),
    name: t.exposeString("name"),
    location: t.field({
      type: LngLatType,
      nullable: true,
      description: "Null for a place with no geometry; skip it when drawing.",
      resolve: (place) => place.location,
    }),
    primaryCategory: t.exposeString("primaryCategory", {
      nullable: true,
      description: "Picks the marker glyph.",
    }),
    categories: t.exposeStringList("categories", {
      description:
        "The whole `places.categories` array — the marker's colour is a " +
        "match against the viewer's item types, not a single category.",
    }),
    rating: t.float({ nullable: true, resolve: (place) => place.rating }),
    confidence: t.float({
      nullable: true,
      description: "Marker-quality input, with `rating` and `isVerified`.",
      resolve: (place) => place.confidence,
    }),
    isVerified: t.boolean({
      nullable: true,
      resolve: (place) => place.isVerified,
    }),
    reviewStatus: t.field({
      type: PlaceReviewStatusEnum,
      description:
        "X27: APPROVED for every shared marker. PENDING / REJECTED markers " +
        "are the viewer's own places under review — drawn as their own " +
        "markers, never clustered — and appear on nobody else's map.",
      resolve: (place) => reviewStatusOut(place.reviewStatus),
    }),
    ratingCount: t.int({
      resolve: (place) => place.ratingCount ?? 0,
      description:
        "F-82: how many ratings `rating` stands on (`places.review_count`); " +
        "0 when none.",
    }),
    myBand: t.int({
      nullable: true,
      resolve: (place) => place.myBand ?? null,
      description:
        "F-82: the viewer's own best band (0–5) for this place across the " +
        "tier lists they created — the owner's pin rank. Null when it is on " +
        "none of theirs; never another person's band.",
    }),
    closedPermanently: t.boolean({
      nullable: true,
      resolve: (place) => place.closedPermanently ?? null,
      description:
        "MAP-3: true when the place closed for good, false when it is known " +
        "not to have, null when nothing is known (show nothing).",
    }),
    photo: t.loadable({
      type: FileType,
      nullable: true,
      // H-141: kept in step with `packages/schema/schema.graphql`.
      description:
        "The place's first mirrored Google photo, for the viewer's own ranked " +
        "pins only (a place on one of their tier lists, `myBand` set); null " +
        "for every other place.",
      // H-135: only a place on the viewer's own tier lists (`myBand` set)
      // gets a photo — the owner's ranked pins, the only ones that draw one.
      // A box holds hundreds of markers, so every other one is null with no
      // FileActor read (nor the presign its `url` would cost), and the ranked
      // ones are read in one loader batch per request, each file once.
      resolve: (place) =>
        place.myBand === null || place.myBand === undefined
          ? null
          : (place.photoFileId ?? null),
      load: (
        fileIds: string[],
        context: ApiContext,
      ): Promise<(FileDto | Error)[]> =>
        Promise.all(
          fileIds.map((fileId) =>
            context
              .actor(FileActorDescriptor, fileId)
              .get()
              .catch((cause: unknown) =>
                cause instanceof Error ? cause : new Error(String(cause)),
              ),
          ),
        ),
    }),
  }),
});

const MapClusterType = builder.objectRef<MapCluster>("MapCluster").implement({
  description:
    "One cluster bubble: a position and a count. The SQL's three clustering " +
    "diagnostics are not exposed — nothing renders them.",
  fields: (t) => ({
    clusterId: t.exposeInt("clusterId"),
    count: t.exposeInt("count", {
      description: "Places collapsed into this bubble.",
    }),
    center: t.field({
      type: LngLatType,
      nullable: true,
      resolve: (cluster) => cluster.center,
    }),
  }),
});

/**
 * A union, not an interface: the two shapes share no field, and a union is
 * also what keeps `plugin-errors` usable on any field that returns this —
 * `directResult: true` cannot wrap a field returning an interface.
 */
const MapEntryUnion = builder.unionType("MapEntry", {
  types: [MapPlaceType, MapClusterType],
  description:
    "A marker or a cluster bubble. Which one you get is the SQL's adaptive " +
    "decision, taken from the viewport's area and density — the same viewport " +
    "returns places when zoomed in and clusters when zoomed out.",
  resolveType: (entry) => (isMapCluster(entry) ? "MapCluster" : "MapPlace"),
});

const MapEntryConnection = builder.connectionObject(
  { type: MapEntryUnion, name: "MapEntryConnection" },
  { name: "MapEntryEdge" },
);

/* -------------------------------------------------------------------------- */
/* Query.mapBrowse                                                             */
/* -------------------------------------------------------------------------- */

/**
 * `tierListIds` as strings, refused when one is not a uuid: the privacy gate
 * reads them in SQL, where a malformed id is a 22P02 and an unexpected error
 * rather than an input error (F-11, C-4).
 */
const tierListIdsArg = (
  ids: readonly (string | number)[] | null | undefined,
): string[] | null => {
  const strings = ids?.map(String) ?? null;
  const bad = malformedTierListId(strings);
  if (bad !== null) {
    throw new ValidationError(`tierListIds: not a tier list id: ${bad}`);
  }
  return strings;
};

builder.queryField("mapBrowse", (t) =>
  t.field({
    type: MapEntryConnection,
    description:
      "Browse a map viewport (MapActor) — the unfiltered counterpart to " +
      "`placeSearch`, whose `query` is required. Returns `MapPlace` markers " +
      "or `MapCluster` bubbles depending on how many places the box holds. " +
      "Signed-in only, and always the viewer's own map: the visit filter " +
      "reads the viewer's interactions and there is no argument for whose. " +
      "A `tierListIds` filter is reduced to the lists the viewer may actually " +
      "see, and returns nothing if none of them are.",
    // A7e — an error union, for the reason `pagination.ts` records.
    errors: {},
    args: {
      ...t.arg.connectionArgs(),
      bounds: t.arg({ type: MapBoundsInput, required: true }),
      categories: t.arg.stringList({
        required: false,
        description: "`places.categories` values, already mapped from types.",
      }),
      kinds: t.arg.stringList({
        required: false,
        description:
          "FR-8: the kind chips, among `food`, `bar`, `beer`, `wine`, " +
          "`coffee`, `shop`, `hotel`. A place passes by its primary " +
          "category's kind, as the tiles' `kinds=` and `mapInView` do.",
      }),
      minRating: t.arg.float({ required: false }),
      visitStatus: t.arg({ type: VisitStatusEnum, required: false }),
      tierListIds: t.arg.idList({ required: false }),
      limit: t.arg.int({
        required: false,
        description:
          `How many features the actor holds, at most ${MAP_RESULT_CAP}. Not ` +
          "pagination: `first`/`after` page that set.",
      }),
    },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      // Before addressing, because `mapActorId` takes a viewer id and an
      // anonymous request has none to give. The actor refuses this too
      // (`ViewActorBase#requireViewerKey`); this is the nicer message.
      if (viewerId === null) {
        throw new ForbiddenError("sign in to browse the map");
      }
      const input = {
        bounds: {
          west: args.bounds.west,
          south: args.bounds.south,
          east: args.bounds.east,
          north: args.bounds.north,
        },
        categories: args.categories ?? null,
        // Checked against MAP_KINDS by the actor (ValidationError).
        kinds: (args.kinds ?? null) as MapKind[] | null,
        minRating: args.minRating ?? null,
        visitStatus: args.visitStatus ?? null,
        tierListIds: tierListIdsArg(args.tierListIds),
        limit: args.limit ?? null,
      };
      return connectionFromPage(
        // Keyed by the viewer and by nothing else. There is no argument that
        // could reach this call site (§2.4, §7).
        await context
          .actor(MapActorDescriptor, mapActorId(viewerId))
          .browse(input, toPageArgs(args)),
      );
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* Query.mapInView (MC-tiles, L30)                                             */
/* -------------------------------------------------------------------------- */

const MapInViewConnection = builder.connectionObject(
  { type: MapPlaceType, name: "MapInViewConnection" },
  { name: "MapInViewEdge" },
);

builder.queryField("mapInView", (t) =>
  t.field({
    type: MapInViewConnection,
    description:
      'The map\'s "In view" rows and count for a box (MapActor.inView), ' +
      "from the same predicate the `/tiles/places` vector tiles are drawn " +
      "from: `totalCount` equals the sum of the tiles' cluster counts and " +
      "points over that box, up to 10,000: past that `totalCount` is " +
      "10,001, meaning more than 10,000 (L10). Counted once, on the first " +
      "page: a later page's cursor carries the count. Best first (rating, " +
      "then rating count, then name). " +
      "Signed-in only; a `tierListIds` filter is reduced to the lists the " +
      "viewer may see and returns nothing if none of them are.",
    errors: {},
    args: {
      ...t.arg.connectionArgs(),
      bounds: t.arg({ type: MapBoundsInput, required: true }),
      categories: t.arg.stringList({
        required: false,
        description: "`places.categories` values, already mapped from types.",
      }),
      kinds: t.arg.stringList({
        required: false,
        description:
          "FR-8: the kind chips, among `food`, `bar`, `beer`, `wine`, " +
          "`coffee`, `shop`, `hotel`. A place passes by its primary " +
          "category's kind, as the tiles' `kinds=` does, so the count " +
          "matches the chip-filtered marks.",
      }),
      minRating: t.arg.float({ required: false }),
      tierListIds: t.arg.idList({ required: false }),
      visitStatus: t.arg({ type: VisitStatusEnum, required: false }),
    },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null) {
        throw new ForbiddenError("sign in to browse the map");
      }
      return connectionFromPage(
        await context.actor(MapActorDescriptor, mapActorId(viewerId)).inView(
          {
            bounds: {
              west: args.bounds.west,
              south: args.bounds.south,
              east: args.bounds.east,
              north: args.bounds.north,
            },
            filters: {
              categories: args.categories ?? null,
              // Checked against MAP_KINDS by the actor (ValidationError).
              kinds: (args.kinds ?? null) as MapKind[] | null,
              minRating: args.minRating ?? null,
              tierListIds: tierListIdsArg(args.tierListIds),
              visitStatus: args.visitStatus ?? null,
            },
          },
          toPageArgs(args),
        ),
      );
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* The viewer's ranks for the places on screen (H5-90 / F-148)                 */
/* -------------------------------------------------------------------------- */

const MapPlaceRankType = builder
  .objectRef<MapPlaceRank>("MapPlaceRank")
  .implement({
    description:
      "The viewer's rank for one place, on the pins' rule: the list the map " +
      "came from when it is one of the viewer's own place lists holding it, " +
      "else their biggest. Describes the viewer only.",
    fields: (t) => ({
      placeId: t.exposeID("placeId"),
      rank: t.exposeInt("rank", {
        description: "1-based, band desc then position, on `listId`.",
      }),
      band: t.exposeInt("band", {
        description:
          "The band on `fromListId` when honoured, else the best band across " +
          "the viewer's place lists.",
      }),
      listId: t.exposeID("listId"),
      listName: t.exposeString("listName"),
      of: t.exposeInt("of", {
        description: "How many entries `listId` holds.",
      }),
      addedAt: t.expose("addedAt", {
        type: "DateTime",
        nullable: true,
        description:
          "F-5: when the place joined `listId` — the map pane's “Added” date.",
      }),
    }),
  });

const MapPlaceRankEdgeType = builder
  .objectRef<MapPlaceRank>("MapPlaceRankEdge")
  .implement({
    fields: (t) => ({
      node: t.field({ type: MapPlaceRankType, resolve: (rank) => rank }),
    }),
  });

/**
 * One page, bounded by the ids asked (at most `MAX_PLACE_RANK_IDS`), so it
 * keeps §1.5's connection shape without a cursor: there is never a next page.
 */
const MapPlaceRanksType = builder
  .objectRef<{ readonly ranks: readonly MapPlaceRank[] }>(
    "MapPlaceRankConnection",
  )
  .implement({
    description:
      "`myPlaceRanks`' answer: one edge per ranked place asked, one page.",
    fields: (t) => ({
      edges: t.field({
        type: [MapPlaceRankEdgeType],
        resolve: (answer) => [...answer.ranks],
      }),
    }),
  });

builder.queryField("myPlaceRanks", (t) =>
  t.field({
    type: MapPlaceRanksType,
    description:
      "The viewer's rank for each place asked (MapActor.ranks), read through " +
      "the same rule the `/tiles/places` pins carry, so a row's rank tile and " +
      "its pin agree. Only the viewer's own place lists rank a place; a " +
      "`fromListId` that is not theirs changes nothing. A place on none of " +
      `their lists has no row. At most ${MAX_PLACE_RANK_IDS} ids. Signed-in only.`,
    errors: {},
    args: {
      placeIds: t.arg.idList({ required: true }),
      fromListId: t.arg.id({ required: false }),
    },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null) {
        throw new ForbiddenError("sign in to see your ranks");
      }
      if (args.placeIds.length > MAX_PLACE_RANK_IDS) {
        throw new ValidationError(
          `placeIds: at most ${MAX_PLACE_RANK_IDS} at once`,
        );
      }
      const placeIds = args.placeIds.map(String);
      const fromListId =
        args.fromListId === null || args.fromListId === undefined
          ? null
          : String(args.fromListId);
      const bad = malformedTierListId([
        ...placeIds,
        ...(fromListId === null ? [] : [fromListId]),
      ]);
      if (bad !== null) {
        throw new ValidationError(`not a place or list id: ${bad}`);
      }
      const ranks = await context
        .actor(MapActorDescriptor, mapActorId(viewerId))
        .ranks({ placeIds, fromListId });
      return { ranks };
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* The chosen lists' places with their towns (H5-156 / F-144)                  */
/* -------------------------------------------------------------------------- */

const MapTownPointType = builder
  .objectRef<MapTownPoint>("MapTownPoint")
  .implement({
    description:
      "One place on the viewer's chosen lists, wherever it is, with its town " +
      "(`places.locality`), for the map's town chips.",
    fields: (t) => ({
      placeId: t.exposeID("placeId"),
      lng: t.exposeFloat("lng"),
      lat: t.exposeFloat("lat"),
      town: t.exposeString("town", { nullable: true }),
      primaryCategory: t.exposeString("primaryCategory", { nullable: true }),
      categories: t.exposeStringList("categories"),
    }),
  });

const MapTownPointEdgeType = builder
  .objectRef<MapTownPoint>("MapTownPointEdge")
  .implement({
    fields: (t) => ({
      node: t.field({ type: MapTownPointType, resolve: (point) => point }),
    }),
  });

/** One page, capped at `MAP_TOWN_POINTS_CAP` rows by the actor; no cursor. */
const MapTownPointsType = builder
  .objectRef<{ readonly points: readonly MapTownPoint[] }>(
    "MapTownPointConnection",
  )
  .implement({
    description: `\`mapTownPoints\`' answer: at most ${MAP_TOWN_POINTS_CAP} edges, one page.`,
    fields: (t) => ({
      edges: t.field({
        type: [MapTownPointEdgeType],
        resolve: (answer) => [...answer.points],
      }),
    }),
  });

builder.queryField("mapTownPoints", (t) =>
  t.field({
    type: MapTownPointsType,
    description:
      "The places on the chosen lists (MapActor.towns), wherever they are, " +
      "each with its town. `tierListIds` goes through the same privacy gate " +
      "as the pins, so a list the viewer may not see reads nothing. No lists " +
      "reads nothing. Signed-in only.",
    errors: {},
    args: {
      tierListIds: t.arg.idList({ required: true }),
    },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null) {
        throw new ForbiddenError("sign in to see your places");
      }
      if (args.tierListIds.length > MAX_TOWN_TIER_LIST_IDS) {
        throw new ValidationError(
          `tierListIds: at most ${MAX_TOWN_TIER_LIST_IDS} at once`,
        );
      }
      const tierListIds = tierListIdsArg(args.tierListIds) ?? [];
      const points = await context
        .actor(MapActorDescriptor, mapActorId(viewerId))
        .towns({ tierListIds });
      return { points };
    },
  }),
);
