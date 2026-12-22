/**
 * `PlaceSearchActor(hash)` — C1 (migration plan §2.3).
 *
 * > | `PlaceSearchActor(hash)` | `performSemanticSearch` 4-hop pipeline;
 * > `search_places_hybrid` + `search_category_vectors` | no | projection |
 *
 * The four hops of `src/app/(authenticated)/map/actions.ts`'s
 * `performSemanticSearch`, in one actor turn:
 *
 *  1. embed the query (`EmbeddingActor`, replacing `getCachedSearchVector`'s
 *     `unstable_cache` around an admin-credentialled `create_search_vector`);
 *  2. `search_category_vectors` for the categories the phrase implies;
 *  3. score those categories — label-type weight × quadratic similarity decay,
 *     ported verbatim from `LABEL_TYPE_WEIGHTS` and `rawSimilarity²`;
 *  4. `search_places_hybrid` with the categories, their scores, the viewport,
 *     the rating floor and the **visibility-filtered** tier-list ids.
 *
 * ## The viewer is always in the key (X27)
 *
 * §2.3's table says "viewer in hash: no" for this actor; §1.5 says the viewer
 * *is* in the hash for "map browse with tier-list or visit filters". Those
 * disagree, because `search_places_hybrid` takes `tier_list_ids`. C1 followed
 * §1.5 and put the viewer in the key only with one of those filters. X27 ended
 * the distinction: every answer now includes the viewer's own places under
 * review (`ownUnsharedMatching`), so `placeSearchActorId` always hashes the
 * viewer and no activation is ever shared between two people.
 *
 * That is not a tidiness point. An unconditional "no" means one activation
 * holds the result set for a tier-list-filtered search, and the *next* viewer
 * to ask the same question — with no right to that tier list — reads the cached
 * answer. It would re-open `target-stack.md` §7's hole one layer above the SQL
 * that A3b left it in. The `ValidationError` in `SearchActorBase` closes the
 * other half: an activation cannot be handed an input that hashes elsewhere.
 *
 * ## The tier-list filter, and the visit filter
 *
 * Both go through `lib/tier-list-visibility.ts` and `lib/place-search-sql.ts`;
 * see those modules for the gap and its fix. `search_places_hybrid` has no
 * visit-status parameter at all — today's `performSemanticSearch` takes
 * `_visitStatuses` and silently drops it — so the filter is applied here, over
 * `user_place_interactions` for `ctx.viewerId` and no one else's.
 *
 * ## Weights
 *
 * `PLACE_SEARCH_WEIGHTS` in `@cellar-assistant/contracts` is the declared
 * source of truth §2.3 asks for. A3b's port left the literals in the PL/pgSQL
 * body, so `place-search-actor.test.ts` reads the deployed function back with
 * `pg_get_functiondef` and asserts the two agree — the drift §2.3 is worried
 * about becomes a red test rather than a silent divergence. Actually
 * parameterising the SQL is §9's deferred "rewriting the two big search SQL
 * functions"; see the C1 report.
 *
 * ## Post-filtering, ported as-is
 *
 * The adaptive relative threshold (`max(top × 0.33, 5)`) and the
 * `overallRelevance` normalisation live in the frontend today. The threshold is
 * a *ranking* decision and moves here; the normalisation is a rendering
 * decision (marker size and opacity) and stays in D5.
 */
import type {
  ActorCategory,
  Ctx,
  PageArgs,
  PlaceSearchActorInterface,
  PlaceSearchHit,
  PlaceSearchInput,
  SearchPage,
} from "@cellar-assistant/contracts";
import {
  CATEGORY_VECTOR_LIMIT,
  CATEGORY_VECTOR_MAX_DISTANCE,
  LABEL_TYPE_WEIGHTS,
  PLACE_SEARCH_RESULT_CAP,
  PlaceSearchActorDescriptor,
  placeSearchActorId,
  ValidationError,
} from "@cellar-assistant/contracts";
import { checkIns, userPlaceInteractions } from "@cellar-assistant/db";
import { and, eq, inArray } from "@cellar-assistant/db/orm";
import type { ActorId, DaprClient } from "@dapr/dapr";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import type { EmbedQuery } from "../lib/embedding-client.ts";
import { daprEmbedQuery } from "../lib/embedding-client.ts";
import { requireSignedIn } from "../lib/guards.ts";
import {
  closedPermanentlyOf,
  decodePoint,
  num,
  searchCategoryVectors,
  searchPlacesHybrid,
} from "../lib/place-search-sql.ts";
import {
  type CountedHits,
  cappedTotal,
  SearchActorBase,
} from "../lib/search-actor-base.ts";
import {
  isStatementTimeout,
  withStatementTimeout,
} from "../lib/statement-timeout.ts";
import { resolveTierListFilter } from "../lib/tier-list-visibility.ts";
import { ownUnsharedMatching } from "../lib/unshared-places.ts";
import { toVectorLiteral } from "../lib/vectors.ts";
import { embeddingUnavailable } from "./item-search-actor.ts";

/**
 * The map's kind words (Map board filters: Coffee, Food, Bar, Beer, Wine; the
 * glyphs' tea), each to the categories it names (H5-90 / F-148). A query whose
 * words include one matches those places by category even where the phrase
 * cannot be embedded, so "coffee" finds the coffee shops whatever their names.
 */
const KIND_WORDS: Readonly<Record<string, readonly string[]>> = {
  coffee: [
    "coffee_shop",
    "cafe",
    "coffee_roastery",
    "coffee_roaster",
    "espresso_bar",
  ],
  cafe: ["cafe", "coffee_shop"],
  tea: ["tea_house", "bubble_tea"],
  food: ["restaurant", "food", "diner", "bistro", "brasserie", "deli"],
  restaurant: ["restaurant", "bistro", "brasserie", "diner"],
  bar: ["bar", "cocktail_bar", "pub", "lounge", "speakeasy", "sports_bar"],
  pub: ["pub", "gastropub"],
  cocktail: ["cocktail_bar"],
  cocktails: ["cocktail_bar"],
  beer: ["beer_bar", "brewery", "brewpub", "taproom", "beer_garden"],
  brewery: ["brewery", "brewpub", "taproom"],
  wine: ["wine_bar", "winery", "wine_tasting_room", "vineyard"],
  winery: ["winery", "vineyard", "wine_tasting_room"],
  sake: ["sake_bar", "izakaya"],
  whiskey: ["whiskey_bar", "distillery"],
  whisky: ["whiskey_bar", "distillery"],
};

/** A kind word's weight: a full, exact category match. */
const KIND_WORD_SCORE = 1;

/** The categories the query's kind words name, first word first, no repeats. */
export const kindWordCategories = (query: string): string[] => {
  const out = new Set<string>();
  // Accents fold, so "café" is "cafe" (V3-7).
  const folded = query
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
  for (const word of folded.split(/[^a-z]+/)) {
    for (const category of KIND_WORDS[word] ?? []) out.add(category);
  }
  return [...out];
};

/** `performSemanticSearch`'s adaptive cut, ported. */
const RELATIVE_CUTOFF = 0.33;
/** `combined_score > 0.05`, expressed on the 0–100 confidence scale. */
const ABSOLUTE_MINIMUM_SCORE = 0.05;

/**
 * DSB-14: how long one search may spend, so it answers inside the api's
 * actor-call budget (`DEFAULT_ACTOR_TIMEOUT_MS`, 15 s) instead of the caller
 * giving up while it runs on. An embedding that has not come back in
 * `embedMs` is treated as unavailable (the search answers by name, D25); a
 * search statement that outlasts `statementMs` answers "no places", uncached.
 */
export type PlaceSearchBudget = {
  readonly embedMs: number;
  readonly statementMs: number;
};

export const PLACE_SEARCH_BUDGET: PlaceSearchBudget = {
  embedMs: 4_000,
  statementMs: 6_000,
};

export class PlaceSearchActor
  extends SearchActorBase<PlaceSearchInput, PlaceSearchHit>
  implements PlaceSearchActorInterface
{
  static readonly category: ActorCategory = PlaceSearchActorDescriptor.category;

  readonly #embed: EmbedQuery;
  readonly #budget: PlaceSearchBudget;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    embed: EmbedQuery = daprEmbedQuery,
    budget: PlaceSearchBudget = PLACE_SEARCH_BUDGET,
  ) {
    super(daprClient, id, db);
    this.#embed = embed;
    this.#budget = budget;
  }

  protected keyFor(input: PlaceSearchInput, viewerId: string | null): string {
    return placeSearchActorId(input, viewerId);
  }

  async results(
    ctx: Ctx,
    input: PlaceSearchInput,
    page: PageArgs,
  ): Promise<SearchPage<PlaceSearchHit>> {
    return this.pageOf(ctx, input, page);
  }

  async all(
    ctx: Ctx,
    input: PlaceSearchInput,
  ): Promise<readonly PlaceSearchHit[]> {
    return this.resultSet(ctx, input);
  }

  /**
   * **Every turn**, before the cached result set is consulted.
   *
   * That matters most here. The tier-list filter is re-resolved on each call,
   * so a tier list that went PRIVATE between two pages stops answering at once
   * rather than at the end of the 5-minute idle window — and a denied filter
   * is `"empty"`, not a throw and not a cached result, because
   * `search_places_hybrid` treats a null `tier_list_ids` as *no filter at all*
   * and reducing a denied filter to null would widen the answer instead of
   * narrowing it (see `lib/tier-list-visibility.ts`).
   */
  protected override async authorize(
    ctx: Ctx,
    input: PlaceSearchInput,
  ): Promise<"allow" | "empty"> {
    requireSignedIn(ctx, "search places");
    if (input.query.trim() === "") {
      throw new ValidationError("a place search needs a query");
    }
    requireLimit(input.limit ?? PLACE_SEARCH_RESULT_CAP);
    // A visit filter with nobody to filter by is an empty answer, never an
    // unfiltered one.
    if (input.visitStatus != null && ctx.viewerId === null) return "empty";
    const filter = await resolveTierListFilter(this.db, ctx, input.tierListIds);
    return filter.kind === "empty" ? "empty" : "allow";
  }

  protected async runSearch(
    ctx: Ctx,
    input: PlaceSearchInput,
  ): Promise<CountedHits<PlaceSearchHit>> {
    const query = input.query.trim();
    const limit = requireLimit(input.limit ?? PLACE_SEARCH_RESULT_CAP);

    // `authorize` has already run this and turned an all-invisible filter into
    // an empty answer; this is the call whose *ids* reach the SQL.
    const tierListFilter = await resolveTierListFilter(
      this.db,
      ctx,
      input.tierListIds,
    );
    if (tierListFilter.kind === "empty") return cappedTotal([], limit);

    const { matchedCategories, categoryScores } = await this.#categories(
      ctx,
      query,
    );

    // DSB-14: both reads under one budget; past it, "no places", uncached.
    let read: {
      readonly rows: Awaited<ReturnType<typeof searchPlacesHybrid>>;
      readonly own: Awaited<ReturnType<typeof ownUnsharedMatching>>;
    };
    try {
      read = await withStatementTimeout(
        this.db,
        this.#budget.statementMs,
        async (tx) => ({
          rows: await searchPlacesHybrid(tx, {
            searchQuery: query,
            matchedCategories,
            categoryScores,
            bounds: input.bounds ?? null,
            minRating: input.minRating ?? null,
            // Semantic (L3): one row past the limit is the proof of "more".
            resultLimit: limit + 1,
            tierListFilter,
            filterCategories: input.filterCategories ?? [],
          }),
          // X27 / D28: the viewer's own places under review, matched on the
          // name they gave it — `search_places_hybrid` cannot see them, and
          // must not see anyone else's.
          own:
            ctx.viewerId === null
              ? []
              : await ownUnsharedMatching(tx, ctx.viewerId, {
                  query,
                  bounds: input.bounds ?? null,
                  filterCategories: input.filterCategories ?? [],
                  minRating: input.minRating ?? null,
                  tierListIds:
                    tierListFilter.kind === "filter"
                      ? tierListFilter.ids
                      : null,
                  limit: limit + 1,
                }),
        }),
      );
    } catch (error) {
      if (!isStatementTimeout(error)) throw error;
      console.warn(
        `[PlaceSearchActor] the search outlasted ${this.#budget.statementMs} ms; answering no places`,
      );
      this.doNotCache();
      return cappedTotal([], limit);
    }
    const { rows, own } = read;

    const hits = rows.map((row): PlaceSearchHit => ({
      placeId: row.id,
      name: row.name,
      location: decodePoint(row.location),
      primaryCategory: row.primary_category,
      categories: row.categories ?? [],
      rating: num(row.rating),
      priceLevel: row.price_level,
      streetAddress: row.street_address,
      locality: row.locality,
      region: row.region,
      isVerified: row.is_verified,
      textRank: Number(row.text_rank),
      trigramSimilarity: Number(row.trigram_similarity),
      categoryScore: Number(row.category_score),
      combinedScore: Number(row.combined_score),
      // `search_places_hybrid` returns shared places only (X27).
      reviewStatus: "approved",
    }));

    // The viewer's own places under review are scored by name similarity on
    // the same 0–1 scale as the shared hits' combined score, so an exact name
    // ranks at the top.
    const ownHits = own.map((row): PlaceSearchHit => ({
      placeId: row.id,
      name: row.name,
      location: row.location,
      primaryCategory: row.primaryCategory,
      categories: row.categories,
      rating: row.rating,
      priceLevel: row.priceLevel,
      streetAddress: row.streetAddress,
      locality: row.locality,
      region: row.region,
      isVerified: row.isVerified,
      textRank: 0,
      trigramSimilarity: row.similarity,
      categoryScore: 0,
      combinedScore: row.similarity,
      reviewStatus: row.reviewStatus,
    }));
    const merged = [...ownHits, ...hits]
      .sort((a, b) => b.combinedScore - a.combinedScore)
      .slice(0, limit + 1);

    // The cut keeps a prefix (its threshold comes from the top score, which
    // the extra row never is), so past it, more than `limit` means more.
    const strong = cutWeakMatches(merged);
    const shown = await this.#applyVisitFilter(ctx, input, strong);
    // The visit filter runs over the read rows only: when they were capped,
    // what survives it is at least the count, not the count.
    const closed = await closedPermanentlyOf(
      this.db,
      shown.map((hit) => hit.placeId),
    );
    const counted = cappedTotal(
      shown.map((hit) => ({
        ...hit,
        closedPermanently: closed.get(hit.placeId) ?? null,
      })),
      limit,
    );
    return strong.length > limit
      ? { ...counted, totalIsLowerBound: true }
      : counted;
  }

  /**
   * Hops 2 and 3. `search_category_vectors` is a pure vector lookup with no
   * visibility dimension — `category_vectors` is seeded reference data (A9).
   */
  async #categories(
    ctx: Ctx,
    query: string,
  ): Promise<{
    matchedCategories: readonly string[];
    categoryScores: readonly number[];
  }> {
    // H5-90 / F-148: a kind word ("coffee", "beer", "wine bar") names its
    // categories outright, embedding or not, at the top weight.
    const words = kindWordCategories(query);
    let vector: readonly number[];
    try {
      vector = await withinMs(
        this.#embed(ctx, query),
        this.#budget.embedMs,
        "the query embedding",
      );
    } catch (error) {
      if (!embeddingUnavailable(error)) throw error;
      // D25 parity (X12): with no embedding there are no implied
      // categories, but `search_places_hybrid` still ranks by the name and
      // the full-text index — the search answers by name rather than
      // failing. Not cached: the embedding may be back on the next turn.
      console.warn(
        "[PlaceSearchActor] the query could not be embedded; matching " +
          `places by name alone: ${String(error)}`,
      );
      this.doNotCache();
      return {
        matchedCategories: words,
        categoryScores: words.map(() => KIND_WORD_SCORE),
      };
    }
    const literal = toVectorLiteral(vector);
    const matches = await searchCategoryVectors(this.db, {
      vectorLiteral: literal,
      maxDistance: CATEGORY_VECTOR_MAX_DISTANCE,
      resultLimit: CATEGORY_VECTOR_LIMIT,
    });

    // Ported verbatim from `performSemanticSearch`: cosine distance → raw
    // similarity, squared to sharpen the decay, times the label-type weight,
    // keeping the best score per category.
    const scores = new Map<string, number>(
      words.map((category) => [category, KIND_WORD_SCORE]),
    );
    for (const match of matches) {
      const distance = Number(match.distance);
      const rawSimilarity = Math.max(0, 1 - distance / 2);
      const typeWeight =
        LABEL_TYPE_WEIGHTS[match.label_type ?? "descriptor"] ?? 0.8;
      const weighted = rawSimilarity * rawSimilarity * typeWeight;
      for (const category of match.associated_categories ?? []) {
        scores.set(category, Math.max(scores.get(category) ?? 0, weighted));
      }
    }

    // Two parallel arrays, index-aligned — the shape the SQL function's
    // `array_position(matched_categories, cat)` lookup requires.
    const matchedCategories = [...scores.keys()];
    return {
      matchedCategories,
      categoryScores: matchedCategories.map((c) => scores.get(c) ?? 0),
    };
  }

  /**
   * `search_places_hybrid` has no visit-status parameter, so the filter runs
   * here — over `ctx.viewerId`'s rows only. Today's semantic path takes a
   * `visitStatuses` argument and silently ignores it.
   */
  async #applyVisitFilter(
    ctx: Ctx,
    input: PlaceSearchInput,
    hits: readonly PlaceSearchHit[],
  ): Promise<readonly PlaceSearchHit[]> {
    const status = input.visitStatus ?? null;
    if (status === null || hits.length === 0) return hits;
    const viewer = ctx.viewerId;
    // A visit filter with nobody to filter by is an empty answer, never an
    // unfiltered one — the same trap `resolveTierListFilter` guards.
    if (viewer === null) return [];

    // F-77 (FR-11): visited is marked visited or named on one of your
    // check-ins, the set Me's places count counts (`UserActor.counts`).
    const ids = hits.map((hit) => hit.placeId);
    const [marked, checkedIn] = await Promise.all([
      this.db
        .select({ placeId: userPlaceInteractions.placeId })
        .from(userPlaceInteractions)
        .where(
          and(
            eq(userPlaceInteractions.userId, viewer),
            eq(userPlaceInteractions.isVisited, true),
            inArray(userPlaceInteractions.placeId, ids),
          ),
        ),
      this.db
        .select({ placeId: checkIns.placeId })
        .from(checkIns)
        .where(
          and(eq(checkIns.userId, viewer), inArray(checkIns.placeId, ids)),
        ),
    ]);
    const rows = [...marked, ...checkedIn];
    const visited = new Set(rows.map((row) => row.placeId));
    return hits.filter((hit) =>
      status === "visited"
        ? visited.has(hit.placeId)
        : !visited.has(hit.placeId),
    );
  }
}

/**
 * `performSemanticSearch`'s adaptive threshold: keep anything within a third of
 * the best score, with an absolute floor. A *ranking* decision, so it moves
 * server-side with the ranking; the marker-size normalisation stays in D5.
 */
const cutWeakMatches = (
  hits: readonly PlaceSearchHit[],
): readonly PlaceSearchHit[] => {
  if (hits.length === 0) return hits;
  const top = Math.max(...hits.map((hit) => hit.combinedScore), 0);
  const threshold = Math.max(top * RELATIVE_CUTOFF, ABSOLUTE_MINIMUM_SCORE);
  return hits.filter((hit) => hit.combinedScore >= threshold);
};

const requireLimit = (value: number): number => {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > PLACE_SEARCH_RESULT_CAP
  ) {
    throw new ValidationError(
      `limit must be an integer in [1, ${PLACE_SEARCH_RESULT_CAP}], got ${value}`,
    );
  }
  return value;
};

/**
 * `work`, or a plain `Error` once `ms` have passed (DSB-14). A plain error is
 * what `embeddingUnavailable` reads as "no embedding", so a slow provider
 * degrades the search to name matching rather than stalling it.
 */
const withinMs = <T>(
  work: Promise<T>,
  ms: number,
  what: string,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what} took longer than ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};
