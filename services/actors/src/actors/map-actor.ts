/**
 * `MapActor(viewerId)` — C2 (migration plan §2.4).
 *
 * > | `MapActor(viewerId)` | `/map` viewport browse | calls
 * > `search_places_adaptive_cluster` with tier-list and visit filters;
 * > **tier-list visibility enforced here** (not enforced today); returns a
 * > reduced projection (id, lat/lng, name, category, rating, cluster flags) |
 *
 * This replaces `performStandardSearch` in
 * `src/app/(authenticated)/map/actions.ts`: one GraphQL call to the
 * `searchPlacesAdaptiveCluster` root field, 27 columns wide, with the client's
 * `tierListIds` and its own `userId` passed straight through as query
 * variables.
 *
 * ## It does not call the SQL — it goes through C1's gate
 *
 * `target-stack.md` §7's map hole is that `search_places_adaptive_cluster` is
 * `SECURITY INVOKER` and reads `tier_list_items` with no visibility check, so
 * knowing a private tier list's id is enough to get its places back. C1 closed
 * it by sanitising the *argument* (`lib/tier-list-visibility.ts`) behind a
 * single call site (`lib/place-search-sql.ts`), and left a static fence:
 * `place-search-sql.test.ts` asserts that no other module under
 * `services/actors/src` so much as names either tier-list-reading function.
 *
 * So this actor calls `searchPlacesAdaptiveCluster(db, ctx, …)` and inherits
 * the gate. It does not get to write its own SQL, and the fence test fails —
 * correctly — if a later change tries. The same wrapper takes `filter_user_id`
 * from `ctx.viewerId` rather than from the request, which closes the second
 * half of the same bug: today's client passes `userId` as a query variable, so
 * it can ask "which of these places has *Bob* visited".
 *
 * ## The filter is re-resolved every turn, and a denied filter is not a null one
 *
 * `authorize` (in `ViewActorBase`, before the held projection) re-runs
 * `resolveTierListFilter` on every call. Two reasons, both load-bearing:
 *
 *  - a tier list that goes PRIVATE between two pages stops answering at once,
 *    rather than at the end of the idle window;
 *  - the SQL treats `tier_list_ids IS NULL` as *no tier-list filter at all*, so
 *    reducing a denied filter to `NULL` would silently widen "these 12 places"
 *    to "every place in the viewport". A filter the viewer may not see is
 *    `"empty"` — an empty page, decided fresh each turn and never held.
 *
 * ## What the projection contains, and why it is smaller than it looks
 *
 * `MapPlace` keeps nine fields out of 27 and `MapCluster` keeps three. The
 * justification is in `packages/contracts/src/views.ts`: every kept field is
 * read by `transformToGeoJSON` or by one of the two scoring functions that
 * decide a marker's icon, colour, size and opacity. The address and contact
 * block belongs to the place drawer, which fetches the place by id; the three
 * clustering diagnostics (`viewport_area_km2`, `density_per_km2`,
 * `clustering_applied`) are read by nothing in the frontend at all.
 *
 * The marker-relevance normalisation stays a rendering decision in D5, exactly
 * as `PlaceSearchActor` left it — which is why `rating`, `confidence`,
 * `isVerified` and `categories` are in the projection rather than a
 * server-computed score.
 *
 * ## The viewer's own places under review (X27 / D28)
 *
 * `search_places_adaptive_cluster` returns shared (`approved`) places only,
 * for everybody — the SQL takes no viewer. The viewer's own `pending` and
 * `rejected` places are added here, from `ownUnsharedInBounds`, with the
 * viewer id from `ctx`: drawn as their own markers with their status, under
 * the same category, rating, tier-list and visit filters, and never folded
 * into a cluster. Nobody else's unshared place can reach this projection.
 */
import type {
  ActorCategory,
  Ctx,
  MapActorInterface,
  MapBrowseInput,
  MapCluster,
  MapEntry,
  MapFilters,
  MapInViewInput,
  MapInViewPage,
  MapKind,
  MapPlace,
  MapPlaceRank,
  MapRanksInput,
  MapTownPoint,
  MapTownsInput,
  Page,
  PageArgs,
  PlacesTileArgs,
  PlacesTileDto,
} from "@cellar-assistant/contracts";
import {
  BudgetExceededError,
  emptyPage,
  ForbiddenError,
  isMapActorIdOf,
  MAP_KINDS,
  MAP_RANKS_MAX_IDS,
  MAP_RESULT_CAP,
  MAP_TOWN_POINTS_CAP,
  MAP_TOWNS_MAX_LISTS,
  MapActorDescriptor,
  malformedTierListId,
  mapKindOf,
  searchHash,
  TILE_MAX_ZOOM,
  ValidationError,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import type { DbOrTx, Tx } from "../lib/db.ts";
import { requireSignedIn } from "../lib/guards.ts";
import { parseInViewCursor, placesInView } from "../lib/map-in-view.ts";
import {
  isUnfiltered,
  type MapPointFilters,
  placeRanksFor,
  placesTile,
  placeTownPoints,
} from "../lib/map-tiles.ts";
import {
  type ClusteredPlaceRow,
  closedPermanentlyOf,
  decodePoint,
  num,
  searchPlacesAdaptiveCluster,
} from "../lib/place-search-sql.ts";
import {
  isStatementTimeout,
  withStatementTimeout,
} from "../lib/statement-timeout.ts";
import { resolveTierListFilter } from "../lib/tier-list-visibility.ts";
import {
  ownUnsharedInBounds,
  type UnsharedMapRow,
} from "../lib/unshared-places.ts";
import { ViewActorBase } from "../lib/view-actor-base.ts";

/**
 * mapperf L5: every read this actor makes is cancelled after 5 s, so a read
 * nobody is waiting for (the api gives up at 15 s) never keeps a connection
 * and this actor's turn busy behind it.
 */
export const MAP_STATEMENT_TIMEOUT_MS = 5_000;

/**
 * C2-11 (FR-8): a filtered tile's whole budget, not each statement's. A tile
 * runs several statements (the gate, the read, the encode), so a per-statement
 * timeout let one run well past 5 s and still answer a full tile.
 */
export const MAP_FILTERED_TILE_BUDGET_MS = MAP_STATEMENT_TIMEOUT_MS;

const tileTimeout = (ms: number) =>
  new BudgetExceededError(
    `the filtered tile took longer than ${ms / 1000} s`,
    "STATEMENT_TIMEOUT",
  );

/**
 * `tx`, with every `execute` from the moment `armed()` turns true held to
 * what is left of `ms` from now: each statement's `statement_timeout` is set to
 * the time left (one `set_config` round trip before it), and a statement due
 * after the deadline is refused without being sent. Every read a tile makes
 * goes through `execute` (`lib/map-tiles.ts`, `lib/map-points-sql.ts`).
 */
const withinBudget = (tx: Tx, ms: number, armed: () => boolean): Tx => {
  const deadline = performance.now() + ms;
  const execute: Tx["execute"] = (async (
    query: Parameters<Tx["execute"]>[0],
  ) => {
    if (!armed()) return tx.execute(query);
    const left = Math.ceil(deadline - performance.now());
    if (left <= 0) throw tileTimeout(ms);
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(left)}, true)`,
    );
    return tx.execute(query);
  }) as Tx["execute"];
  return new Proxy(tx, {
    get(target, prop) {
      if (prop === "execute") return execute;
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
};

/** FR-8: the kind chips, each one of `MAP_KINDS`, deduplicated and sorted. */
const requireKinds = (
  kinds: readonly string[] | null | undefined,
): MapKind[] => {
  for (const kind of kinds ?? []) {
    if (!(MAP_KINDS as readonly string[]).includes(kind)) {
      throw new ValidationError(`kinds must be among ${MAP_KINDS.join(", ")}`);
    }
  }
  return [...new Set(kinds ?? [])].sort() as MapKind[];
};

export class MapActor
  extends ViewActorBase<MapBrowseInput, MapEntry>
  implements MapActorInterface
{
  static readonly category: ActorCategory = MapActorDescriptor.category;

  /** {@link MAP_FILTERED_TILE_BUDGET_MS}; a test may lower it. */
  static filteredTileBudgetMs = MAP_FILTERED_TILE_BUDGET_MS;

  /**
   * `run` inside a transaction whose statements time out at
   * {@link MAP_STATEMENT_TIMEOUT_MS}. A timeout is a `BudgetExceededError`
   * with reason `STATEMENT_TIMEOUT`: the tile route's 503, GraphQL's
   * `BUDGET_EXCEEDED` (L5, spec-gap 14).
   */
  async #read<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await withStatementTimeout(this.db, MAP_STATEMENT_TIMEOUT_MS, run);
    } catch (error) {
      if (!isStatementTimeout(error)) throw error;
      throw new BudgetExceededError(
        `the map read took longer than ${MAP_STATEMENT_TIMEOUT_MS / 1000} s`,
        "STATEMENT_TIMEOUT",
      );
    }
  }

  /** §2.4's `browse`, paged (§1.5: there is no unbounded read). */
  async browse(
    ctx: Ctx,
    input: MapBrowseInput,
    page: PageArgs,
  ): Promise<Page<MapEntry>> {
    return this.pageOf(ctx, input, page);
  }

  /**
   * The whole capped viewport in one call — what the map itself wants, since a
   * marker layer draws every feature at once. Still bounded: the SQL caps at
   * `MAP_RESULT_CAP` and `requireLimit` refuses anything larger.
   */
  async all(ctx: Ctx, input: MapBrowseInput): Promise<readonly MapEntry[]> {
    return this.allOf(ctx, input);
  }

  /**
   * MC-tiles (L18): one vector tile of the places this viewer may see,
   * through the same predicate as {@link inView} (`lib/map-tiles.ts`).
   * Nothing is held between turns: a tile is a fresh read every time, and
   * the api's `Cache-Control: private, max-age=60` is the only cache.
   * Called on one of the viewer's tile shards (`mapTileActorId`, L4).
   */
  async tile(ctx: Ctx, args: PlacesTileArgs): Promise<PlacesTileDto> {
    let filtered = false;
    try {
      // One transaction for the gate and the draw: a tile is the hot path.
      // A filtered tile's statements share one budget, counted from here.
      const budget = MapActor.filteredTileBudgetMs;
      const bytes = await this.#read(async (raw) => {
        const tx = withinBudget(raw, budget, () => filtered);
        const filters = await this.#authorizeTiles(ctx, args, "tile", tx);
        requireTile(args);
        if (filters === null) return Buffer.alloc(0);
        filtered = !isUnfiltered(filters);
        return placesTile(tx, ctx, args, filters);
      });
      return { bytes: bytes.toString("base64"), empty: bytes.length === 0 };
    } catch (error) {
      // FR-8: a filtered tile never fails for taking too long. It is empty,
      // and says so (`filterTimeout`; the route's x-map-filter-timeout), so
      // the client can ask for a closer zoom. An unfiltered one still does.
      if (
        filtered &&
        error instanceof BudgetExceededError &&
        error.reason === "STATEMENT_TIMEOUT"
      ) {
        return { bytes: "", empty: true, filterTimeout: true };
      }
      throw error;
    }
  }

  /**
   * MC-tiles (L30): the "In view" rows and their count for a box, from the
   * predicate the tiles draw, so the count equals the sum of the tile's
   * cluster counts and points over that box.
   */
  async inView(
    ctx: Ctx,
    input: MapInViewInput,
    page: PageArgs,
  ): Promise<MapInViewPage> {
    const filters = await this.#authorizeTiles(ctx, input.filters ?? {});
    requireBounds(input.bounds);
    // mapperf (spec-gap 15): keyset pages; the cursor carries the box's count.
    if (page.offset !== undefined) {
      throw new ValidationError("In view pages by cursor, not by offset");
    }
    const after = page.after === null ? null : parseInViewCursor(page.after);
    if (filters === null) return { ...emptyPage<MapPlace>(), total: 0 };
    return this.#read(async (tx) => {
      const view = await placesInView(tx, ctx, input.bounds, filters, {
        first: page.first,
        after,
      });
      const closed = await closedPermanentlyOf(
        tx,
        view.entries.map(({ node }) => node.placeId),
      );
      return {
        ...view,
        entries: view.entries.map((entry) => ({
          ...entry,
          node: {
            ...entry.node,
            closedPermanently: closed.get(entry.node.placeId) ?? null,
          },
        })),
      };
    });
  }

  /**
   * H5-90 / F-148: the viewer's rank for each place asked, read through the
   * pins' own `ranksSql` (`placeRanksFor`), so a row's rank tile and its pin
   * agree. Only the viewer's own lists rank a place; a `fromListId` that is
   * not theirs changes nothing. At most `MAP_RANKS_MAX_IDS` ids per call.
   */
  async ranks(
    ctx: Ctx,
    input: MapRanksInput,
  ): Promise<readonly MapPlaceRank[]> {
    await this.#authorizeTiles(ctx, {});
    if (input.placeIds.length > MAP_RANKS_MAX_IDS) {
      throw new ValidationError(
        `ask for at most ${MAP_RANKS_MAX_IDS} places' ranks at once`,
      );
    }
    const fromListId = input.fromListId ?? null;
    const malformed = malformedTierListId([
      ...input.placeIds,
      ...(fromListId === null ? [] : [fromListId]),
    ]);
    if (malformed !== null) {
      throw new ValidationError(`not a place or list id: ${malformed}`);
    }
    return this.#read((tx) =>
      placeRanksFor(tx, ctx, input.placeIds, fromListId),
    );
  }

  /**
   * H5-156 / F-144: the places on the viewer's chosen lists, wherever they
   * are, with their towns, for the town chips. The lists go through the same
   * privacy gate as every map read (L31); none, or none visible, reads nothing.
   */
  async towns(
    ctx: Ctx,
    input: MapTownsInput,
  ): Promise<readonly MapTownPoint[]> {
    if (input.tierListIds.length > MAP_TOWNS_MAX_LISTS) {
      throw new ValidationError(
        `name at most ${MAP_TOWNS_MAX_LISTS} lists at once`,
      );
    }
    const bad = malformedTierListId(input.tierListIds);
    if (bad !== null) {
      throw new ValidationError(`not a tier list id: ${bad}`);
    }
    const filters = await this.#authorizeTiles(ctx, {
      tierListIds: [...input.tierListIds],
    });
    if (filters === null || input.tierListIds.length === 0) return [];
    return this.#read((tx) =>
      placeTownPoints(tx, ctx, filters, MAP_TOWN_POINTS_CAP),
    );
  }

  /**
   * The same per-turn checks `browse` gets from `ViewActorBase`: this actor's
   * own viewer only, signed in, and the tier-list filter re-resolved through
   * the privacy gate (L31). `null` means "an empty answer", never "no filter".
   * A `tile` call may also arrive on one of the viewer's tile shards (L4);
   * every other read stays on the viewer's own id.
   */
  async #authorizeTiles(
    ctx: Ctx,
    filters: MapFilters,
    method: "tile" | "other" = "other",
    tx: Tx | null = null,
  ): Promise<MapPointFilters | null> {
    const mine =
      ctx.viewerId !== null &&
      (method === "tile"
        ? isMapActorIdOf(ctx.viewerId, this.key)
        : ctx.viewerId === this.key);
    if (!mine) {
      throw new ForbiddenError(
        `MapActor(${this.key}) may only be called by that viewer`,
      );
    }
    requireSignedIn(ctx, "browse the map");
    const tierListFilter =
      tx === null
        ? await this.#read((t) =>
            resolveTierListFilter(t, ctx, filters.tierListIds),
          )
        : await resolveTierListFilter(tx, ctx, filters.tierListIds);
    if (tierListFilter.kind === "empty") return null;
    if (filters.minRating != null && !Number.isFinite(filters.minRating)) {
      throw new ValidationError("minRating must be a finite number");
    }
    const kinds = requireKinds(filters.kinds);
    return {
      categories: filters.categories ?? [],
      kinds: [...new Set(kinds)].sort(),
      minRating: filters.minRating ?? null,
      tierListFilter,
      visitStatus: filters.visitStatus ?? null,
    };
  }

  protected projectionKey(input: MapBrowseInput): string {
    return searchHash({
      kind: "map-browse",
      bounds: input.bounds,
      categories: input.categories ?? [],
      kinds: requireKinds(input.kinds),
      minRating: input.minRating ?? null,
      visitStatus: input.visitStatus ?? null,
      tierListIds: input.tierListIds ?? [],
      limit: input.limit ?? MAP_RESULT_CAP,
    });
  }

  /**
   * **Every turn**, before the held projection (§1.5).
   *
   * `ViewActorBase` has already refused any caller whose `ctx.viewerId` is not
   * this actor's id, so this adds the rules that depend on the *input*.
   */
  protected override async authorize(
    ctx: Ctx,
    input: MapBrowseInput,
  ): Promise<"allow" | "empty"> {
    requireSignedIn(ctx, "browse the map");
    requireBounds(input.bounds);
    requireLimit(input.limit ?? MAP_RESULT_CAP);
    requireKinds(input.kinds);
    // A visit filter with nobody to filter by is an empty answer, never an
    // unfiltered one — the same trap the tier-list filter has.
    if (input.visitStatus != null && ctx.viewerId === null) return "empty";
    const filter = await this.#read((tx) =>
      resolveTierListFilter(tx, ctx, input.tierListIds),
    );
    return filter.kind === "empty" ? "empty" : "allow";
  }

  protected async project(
    ctx: Ctx,
    input: MapBrowseInput,
  ): Promise<readonly MapEntry[]> {
    return this.#read((tx) => this.#project(tx, ctx, input));
  }

  async #project(
    db: DbOrTx,
    ctx: Ctx,
    input: MapBrowseInput,
  ): Promise<readonly MapEntry[]> {
    // `authorize` has already turned an all-invisible filter into an empty
    // answer; this is the call whose *ids* reach the SQL. Re-resolved rather
    // than carried over, because a `TierListFilter` is derived from rows this
    // actor does not own and must not cache (§1.3).
    const tierListFilter = await resolveTierListFilter(
      db,
      ctx,
      input.tierListIds,
    );
    if (tierListFilter.kind === "empty") return [];

    const limit = requireLimit(input.limit ?? MAP_RESULT_CAP);
    const rows = await searchPlacesAdaptiveCluster(db, ctx, {
      bounds: input.bounds,
      categoryFilter: input.categories ?? [],
      kindSlots: requireKinds(input.kinds).map((kind) =>
        MAP_KINDS.indexOf(kind),
      ),
      minRating: input.minRating ?? null,
      visitStatusFilter: input.visitStatus ?? null,
      resultLimit: limit,
      tierListFilter,
    });

    // X27: the viewer's own unshared places, never anyone else's. FR-8: by
    // the chips' kinds too, by primary category, as the function filters.
    const kinds = requireKinds(input.kinds);
    const ownAll =
      ctx.viewerId === null
        ? []
        : await ownUnsharedInBounds(db, ctx.viewerId, {
            bounds: input.bounds,
            categories: input.categories ?? [],
            minRating: input.minRating ?? null,
            tierListIds:
              tierListFilter.kind === "filter" ? tierListFilter.ids : null,
            visitStatus: input.visitStatus ?? null,
            limit,
          });
    const own =
      kinds.length === 0
        ? ownAll
        : ownAll.filter((row) => {
            const kind = mapKindOf(row.primaryCategory);
            return kind !== null && kinds.includes(kind);
          });

    // Own places first, so the cap never drops the marker the creator is
    // most likely looking for; the whole answer still honours `limit`.
    const entries = [
      ...own.map(unsharedToMapEntry),
      ...rows.map(toMapEntry),
    ].slice(0, limit);
    return this.#withPinExtras(db, ctx, entries);
  }

  /**
   * F-82: the owner's pin layer reads three things the clustering SQL does not
   * return per marker — the rating count, the viewer's own band and a photo.
   * One batched read for every place marker in the answer, never one per pin.
   */
  async #withPinExtras(
    db: DbOrTx,
    ctx: Ctx,
    entries: readonly MapEntryDraft[],
  ): Promise<readonly MapEntry[]> {
    const ids = entries.flatMap((entry) =>
      entry.kind === "place" ? [entry.placeId] : [],
    );
    const extras = new Map<string, PinExtrasRow>();
    if (ids.length > 0) {
      const idArray = sql`${`{${ids.join(",")}}`}::uuid[]`;
      const viewer = ctx.viewerId;
      const { rows } = await db.execute<PinExtrasRow>(sql`
        select p.id,
               coalesce(p.review_count, 0)::int as rating_count,
               ${
                 viewer === null
                   ? sql`null::int`
                   : sql`(
                       select max(tli.band)::int
                       from public.tier_list_items tli
                       join public.tier_lists tl on tl.id = tli.tier_list_id
                       where tli.place_id = p.id
                         and tl.created_by_id = ${viewer}::uuid
                     )`
               } as my_band,
               (
                 select pgp.storage_file_id
                 from public.place_google_photos pgp
                 where pgp.place_id = p.id and pgp.storage_file_id is not null
                 order by pgp.display_order asc, pgp.created_at asc
                 limit 1
               ) as photo_file_id
        from public.places p
        where p.id = any(${idArray})
      `);
      for (const row of rows) extras.set(row.id, row);
    }
    const closed = await closedPermanentlyOf(db, ids);
    return entries.map((entry) => {
      if (entry.kind === "cluster") return entry;
      const extra = extras.get(entry.placeId);
      return {
        ...entry,
        ratingCount: extra?.rating_count ?? 0,
        myBand: extra?.my_band ?? null,
        photoFileId: extra?.photo_file_id ?? null,
        closedPermanently: closed.get(entry.placeId) ?? null,
      };
    });
  }
}

type PinExtrasRow = {
  readonly id: string;
  readonly rating_count: number;
  readonly my_band: number | null;
  readonly photo_file_id: string | null;
};

/** A marker before {@link MapActor.#withPinExtras} adds the F-82 fields. */
type MapEntryDraft =
  | Omit<
      MapPlace,
      "ratingCount" | "myBand" | "photoFileId" | "closedPermanently"
    >
  | MapCluster;

/**
 * One row → one marker. The `is_cluster` branch is the SQL's own: a clustered
 * row carries `cluster_id`/`cluster_count`/`cluster_center` and leaves the
 * place columns null, and a place row the reverse.
 */
const toMapEntry = (row: ClusteredPlaceRow): MapEntryDraft =>
  row.is_cluster === true
    ? {
        kind: "cluster",
        clusterId: row.cluster_id ?? 0,
        count: row.cluster_count ?? 0,
        center: decodePoint(row.cluster_center),
      }
    : {
        kind: "place",
        placeId: row.id,
        name: row.name,
        location: decodePoint(row.location),
        primaryCategory: row.primary_category,
        categories: row.categories ?? [],
        rating: num(row.rating),
        confidence: num(row.confidence),
        isVerified: row.is_verified,
        // The SQL returns shared places only (module doc).
        reviewStatus: "approved",
      };

/** One of the viewer's own unshared places → its own marker. */
const unsharedToMapEntry = (row: UnsharedMapRow): MapEntryDraft => ({
  kind: "place",
  placeId: row.id,
  name: row.name,
  location: row.location,
  primaryCategory: row.primaryCategory,
  categories: row.categories,
  rating: row.rating,
  confidence: row.confidence,
  isVerified: row.isVerified,
  reviewStatus: row.reviewStatus,
});

/**
 * A viewport has to be a real box. `search_places_adaptive_cluster` derives its
 * clustering thresholds from the viewport's area and largest dimension, so a
 * degenerate or inverted box does not fail — it silently picks a nonsense
 * clustering regime, which is worse.
 */
const requireBounds = (bounds: MapBrowseInput["bounds"]): void => {
  const finite = [bounds.west, bounds.south, bounds.east, bounds.north].every(
    (value) => Number.isFinite(value),
  );
  if (!finite) {
    throw new ValidationError("map bounds must be four finite numbers");
  }
  if (bounds.west >= bounds.east || bounds.south >= bounds.north) {
    throw new ValidationError(
      `map bounds must satisfy west < east and south < north, got ` +
        `[${bounds.west}, ${bounds.south}, ${bounds.east}, ${bounds.north}]`,
    );
  }
  if (
    bounds.west < -180 ||
    bounds.east > 180 ||
    bounds.south < -90 ||
    bounds.north > 90
  ) {
    throw new ValidationError("map bounds must lie within WGS-84 limits");
  }
};

const requireTile = ({ z, x, y }: PlacesTileArgs): void => {
  const whole = [z, x, y].every(
    (value) => Number.isInteger(value) && value >= 0,
  );
  if (!whole || z > TILE_MAX_ZOOM || x >= 2 ** z || y >= 2 ** z) {
    throw new ValidationError(`no such tile ${z}/${x}/${y}`);
  }
};

const requireLimit = (value: number): number => {
  if (!Number.isInteger(value) || value < 1 || value > MAP_RESULT_CAP) {
    throw new ValidationError(
      `limit must be an integer in [1, ${MAP_RESULT_CAP}], got ${value}`,
    );
  }
  return value;
};
