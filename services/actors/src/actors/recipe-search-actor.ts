/**
 * `RecipeSearchActor(hash)` — C1 (migration plan §2.3).
 *
 * > | `RecipeSearchActor(hash)` | recipe group `_ilike` search, `recipe_vectors`
 * > match | no | projection |
 *
 * Replaces the two halves of `src/lib/recipe-search.ts`: `SearchRecipesQuery`
 * (`_ilike` over `name`, `description` and `type`, newest first) and
 * `SemanticRecipeSearchQuery` (`recipe_vectors.distance` with a `_lte`
 * threshold, closest first). One actor, because they are one feature: the page
 * runs the lexical query when the box has a word in it and the semantic one
 * when it has a phrase, and a caller should not have to know which.
 *
 * **This actor does not touch B6's aggregate.** It reads `recipes` and
 * `recipe_vectors` directly — §1.1 lets a search actor read any table — and
 * writes nothing. `RecipeActor` remains the single writer of both.
 *
 * ## Which query runs
 *
 * - `semanticQuery` set → embed it, rank by cosine distance, cut at
 *   `maxDistance` (0.8, today's threshold).
 * - `term` set, no `semanticQuery` → `_ilike` over the three columns, ordered
 *   by exact-name match, then name length, then name, then id.
 * - Both → the `_ilike` narrows the candidate set and the vector ranks it,
 *   which is the shape `/recipes` actually wants and neither old query offered.
 * - Neither → the newest recipes, capped. Today's `GetAllRecipesQuery`.
 *
 * `type` (`food` | `cocktail`) filters all four.
 *
 * ## Ordering, and why `created_at` is never the last word
 *
 * The lexical order today is `created_at desc` alone. Inside the test harness
 * `now()` is constant for the whole transaction (B1's note), so every fixture
 * row ties and `created_at desc` is not an order at all — and in production two
 * recipes imported in one batch tie just as hard. Every ordering here ends in
 * `id`, so the offset cursor §1.5 gives search actors means the same thing on
 * the next page.
 *
 * ## Viewer: in the key, since X15
 *
 * Recipes are private first (D22): the answer is the viewer's own recipes and
 * drafts, their friends' FRIENDS ones and everyone's PUBLIC ones —
 * `recipeVisibleSql` (`../lib/recipe-visibility.ts`), inside both queries so
 * the vector scan keeps going until `limit` *visible* rows pass. So the
 * activation is the viewer's (`recipeSearchActorId` hashes the viewer id) and
 * a cached result set can never be handed to someone else. The menu
 * matcher's `system` ctx has its own (viewer `null`) activation and sees
 * shared recipes only — its answer lands on a place's menu.
 */
import type {
  ActorCategory,
  Ctx,
  PageArgs,
  RecipeSearchActorInterface,
  RecipeSearchHit,
  RecipeSearchInput,
  SearchPage,
} from "@cellar-assistant/contracts";
import {
  RECIPE_HYBRID_DISTANCE_GAP,
  RECIPE_HYBRID_MAX_DISTANCE,
  RECIPE_SEARCH_MAX_DISTANCE,
  RECIPE_SEARCH_RESULT_CAP,
  RecipeSearchActorDescriptor,
  recipeSearchActorId,
  ValidationError,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import type { ActorId, DaprClient } from "@dapr/dapr";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import type { EmbedQuery } from "../lib/embedding-client.ts";
import { daprEmbedQuery } from "../lib/embedding-client.ts";
import { requireSignedIn } from "../lib/guards.ts";
import { withHnswScan } from "../lib/hnsw.ts";
import { recipeScope, recipeVisibleSql } from "../lib/recipe-visibility.ts";
import {
  type CountedHits,
  cappedTotal,
  exactTotal,
  SearchActorBase,
} from "../lib/search-actor-base.ts";
import { toVectorLiteral } from "../lib/vectors.ts";
import { escapeLike } from "./brand-search-actor.ts";
import { embeddingUnavailable } from "./item-search-actor.ts";

type Row = {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly type: string;
  readonly recipe_group_id: string | null;
  readonly distance: string | number | null;
};

export class RecipeSearchActor
  extends SearchActorBase<RecipeSearchInput, RecipeSearchHit>
  implements RecipeSearchActorInterface
{
  static readonly category: ActorCategory =
    RecipeSearchActorDescriptor.category;

  readonly #embed: EmbedQuery;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    embed: EmbedQuery = daprEmbedQuery,
  ) {
    super(daprClient, id, db);
    this.#embed = embed;
  }

  protected keyFor(input: RecipeSearchInput, viewerId: string | null): string {
    return recipeSearchActorId(input, viewerId);
  }

  /**
   * Signed in, or the `system` menu matcher (`requireSignedIn` admits it).
   * The rows themselves are narrowed per viewer inside the query (module doc).
   */
  protected override async authorize(ctx: Ctx): Promise<"allow"> {
    requireSignedIn(ctx, "search recipes");
    return "allow";
  }

  async results(
    ctx: Ctx,
    input: RecipeSearchInput,
    page: PageArgs,
  ): Promise<SearchPage<RecipeSearchHit>> {
    return this.pageOf(ctx, input, page);
  }

  async all(
    ctx: Ctx,
    input: RecipeSearchInput,
  ): Promise<readonly RecipeSearchHit[]> {
    return this.resultSet(ctx, input);
  }

  protected async runSearch(
    ctx: Ctx,
    input: RecipeSearchInput,
  ): Promise<CountedHits<RecipeSearchHit>> {
    const term = (input.term ?? "").trim();
    const semanticQuery = (input.semanticQuery ?? "").trim();
    const type = (input.type ?? "").trim();
    const limit = requireLimit(input.limit ?? RECIPE_SEARCH_RESULT_CAP);
    const maxDistance = requireDistance(
      input.maxDistance ?? RECIPE_SEARCH_MAX_DISTANCE,
    );

    if (input.hybrid === true) {
      return this.#hybrid(ctx, {
        term,
        type,
        limit,
        maxDistance: requireDistance(
          input.maxDistance ?? RECIPE_HYBRID_MAX_DISTANCE,
        ),
      });
    }

    const pattern = term === "" ? null : `%${escapeLike(term)}%`;
    const lexical =
      pattern === null
        ? sql`true`
        : sql`(public.fold_accents(r.name) ilike public.fold_accents(${pattern}) escape '\\'
               or public.fold_accents(coalesce(r.description, '')) ilike public.fold_accents(${pattern}) escape '\\'
               or r.type ilike ${pattern} escape '\\')`;
    const typeFilter = type === "" ? sql`true` : sql`r.type = ${type}`;
    const visible = recipeVisibleSql(await recipeScope(this.db, ctx));

    if (semanticQuery === "") {
      // `/recipes` lists from here, so a recipe just saved, shared or deleted
      // shows on the next read. The query is cheap; nothing is held.
      this.doNotCache();
      const { rows } = await this.db.execute<Row>(sql`
        select r.id, r.name, r.description, r.type, r.recipe_group_id,
               null::float8 as distance
        from public.recipes r
        where ${lexical} and ${typeFilter} and ${visible}
        order by (lower(public.fold_accents(r.name)) = public.fold_accents(${term.toLowerCase()})) desc,
                 r.created_at desc nulls last,
                 lower(r.name) asc,
                 r.id asc
        limit ${limit}
      `);
      // Lexical, so exact (L3): the same `where`, counted without the limit.
      const { rows: counted } = await this.db.execute<{ n: number }>(sql`
        select count(*)::int as n
        from public.recipes r
        where ${lexical} and ${typeFilter} and ${visible}
      `);
      return exactTotal(rows.map(toHit), counted[0]?.n ?? 0);
    }

    const literal = toVectorLiteral(await this.#embed(ctx, semanticQuery));
    // `ORDER BY rv.vector <=> q LIMIT k` over `idx_recipe_vectors_hnsw_cosine`
    // (`../lib/hnsw.ts`), with the lexical and type filters inside the scan so
    // the iterative scan keeps going until k recipes pass them. The old
    // `min(distance) … GROUP BY … HAVING` read and sorted every vector; since
    // `recipe_vectors_one_per_recipe` a recipe has at most one, so `min` over
    // one row was the row. The cutoff is applied to the k rows afterwards.
    const { rows } = await withHnswScan(this.db, (tx) =>
      tx.execute<Row>(sql`
        with nearest as materialized (
          select r.id, r.name, r.description, r.type, r.recipe_group_id,
                 (rv.vector <=> ${literal}::halfvec)::float8 as distance
          from public.recipe_vectors rv
          join public.recipes r on r.id = rv.recipe_id
          where rv.vector is not null and ${lexical} and ${typeFilter}
            and ${visible}
          order by rv.vector <=> ${literal}::halfvec
          limit ${limit + 1}
        )
        select id, name, description, type, recipe_group_id, distance
        from nearest
        where distance <= ${maxDistance}
        order by distance asc, lower(name) asc, id asc
      `),
    );
    // Semantic: one row past the limit says "more" (shown "200+"), and since
    // the scan is nearest-first, a cut-off row means every later one is too.
    return cappedTotal(rows.map(toHit), limit);
  }

  /**
   * X12 / D9 — universal search's Recipes: the recipes whose **name**
   * contains the term, then the ones whose meaning is near it.
   *
   * Names only in the lexical half: a description match on a short term is
   * mostly noise ("gin" is in "ginger"), and the semantic half finds the
   * recipes a description makes relevant. The semantic half is cut twice —
   * at `maxDistance`, and at {@link RECIPE_HYBRID_DISTANCE_GAP} past the
   * nearest recipe — so a phrase about something else entirely returns
   * nothing rather than the least-unrelated recipes.
   */
  async #hybrid(
    ctx: Ctx,
    q: {
      readonly term: string;
      readonly type: string;
      readonly limit: number;
      readonly maxDistance: number;
    },
  ): Promise<CountedHits<RecipeSearchHit>> {
    if (q.term === "") {
      throw new ValidationError("a hybrid recipe search needs a term");
    }
    const contains = `%${escapeLike(q.term)}%`;
    const startsWith = `${escapeLike(q.term)}%`;
    const typeFilter = q.type === "" ? sql`true` : sql`r.type = ${q.type}`;
    // X15 (D22): both halves are the viewer's, like the plain search — the
    // filter sits inside the vector scan so it keeps going until `limit`
    // visible recipes pass.
    const visible = recipeVisibleSql(await recipeScope(this.db, ctx));
    const { rows: named } = await this.db.execute<Row>(sql`
      select r.id, r.name, r.description, r.type, r.recipe_group_id,
             null::float8 as distance
      from public.recipes r
      where public.fold_accents(r.name) ilike public.fold_accents(${contains}) escape '\\' and ${typeFilter}
        and ${visible}
      order by (lower(public.fold_accents(r.name)) = public.fold_accents(${q.term.toLowerCase()})) desc,
               (public.fold_accents(r.name) ilike public.fold_accents(${startsWith}) escape '\\') desc,
               length(r.name) asc,
               lower(r.name) asc,
               r.id asc
      limit ${q.limit + 1}
    `);

    let vector: readonly number[];
    try {
      vector = await this.#embed(ctx, q.term);
    } catch (error) {
      if (!embeddingUnavailable(error)) throw error;
      // D25 parity: the names still answer. Not cached — the embedding may
      // be back on the next turn.
      this.doNotCache();
      return cappedTotal(named.map(toHit), q.limit);
    }
    const literal = toVectorLiteral(vector);
    const { rows: near } = await withHnswScan(this.db, (tx) =>
      tx.execute<Row>(sql`
        with nearest as materialized (
          select r.id, r.name, r.description, r.type, r.recipe_group_id,
                 (rv.vector <=> ${literal}::halfvec)::float8 as distance
          from public.recipe_vectors rv
          join public.recipes r on r.id = rv.recipe_id
          where rv.vector is not null and ${typeFilter} and ${visible}
          order by rv.vector <=> ${literal}::halfvec
          limit ${q.limit + 1}
        )
        select id, name, description, type, recipe_group_id, distance
        from nearest
        where distance <= ${q.maxDistance}
        order by distance asc, lower(name) asc, id asc
      `),
    );
    // Both halves read one row past the limit, so a merge longer than the
    // limit proves more matches; one at or under it is every match.
    return cappedTotal(
      mergeHybridRecipes(named.map(toHit), near.map(toHit), q.limit + 1),
      q.limit,
    );
  }
}

/**
 * The name matches, then the semantic hits within
 * {@link RECIPE_HYBRID_DISTANCE_GAP} of the nearest one that are not
 * already listed, capped at `limit`. Pure, for `recipe-search-actor.test.ts`.
 */
export const mergeHybridRecipes = (
  named: readonly RecipeSearchHit[],
  near: readonly RecipeSearchHit[],
  limit: number,
): RecipeSearchHit[] => {
  const nearest = near[0]?.distance ?? null;
  const listed = new Set(named.map((hit) => hit.recipeId));
  const semantic = near.filter(
    (hit) =>
      !listed.has(hit.recipeId) &&
      nearest !== null &&
      hit.distance !== null &&
      hit.distance <= nearest + RECIPE_HYBRID_DISTANCE_GAP,
  );
  return [...named, ...semantic].slice(0, limit);
};

const toHit = (row: Row): RecipeSearchHit => ({
  recipeId: row.id,
  name: row.name,
  description: row.description,
  type: row.type,
  recipeGroupId: row.recipe_group_id,
  distance: row.distance === null ? null : Number(row.distance),
});

const requireLimit = (value: number): number => {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > RECIPE_SEARCH_RESULT_CAP
  ) {
    throw new ValidationError(
      `limit must be an integer in [1, ${RECIPE_SEARCH_RESULT_CAP}], got ${value}`,
    );
  }
  return value;
};

const requireDistance = (value: number): number => {
  if (!Number.isFinite(value) || value < 0 || value > 2) {
    throw new ValidationError(
      `maxDistance must be a cosine distance in [0, 2], got ${value}`,
    );
  }
  return value;
};
