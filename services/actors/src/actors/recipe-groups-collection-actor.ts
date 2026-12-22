/**
 * `RecipeGroupsCollectionActor(hash(filter))` — C3 (migration plan §2.2).
 *
 * > | `RecipeGroupsCollectionActor()` | `/recipes` list, category filter, paged
 * > | **projection** |
 *
 * **A projection**, and §2.2 is right about why: this is §1.5's
 * high-cardinality catalog case. Every field the index card renders — name,
 * description, category, base spirit, tags, image, recipe count — is a
 * `recipe_groups` column or one cheap aggregate over `recipes`, so a page of
 * ids would be twenty cold `RecipeGroupActor` activations re-reading rows this
 * one query already returned. `RecipeGroupActor` loads its recipes, votes and
 * ingredients on activate; paying that to render a card is the N+1 §1.5 exists
 * to avoid.
 *
 * ## It is keyed by its filter, not by nothing
 *
 * §2.2 writes it `RecipeGroupsCollectionActor()`, a true singleton. §1.5 warns
 * against exactly that: *"Reference and other singleton read actors are a
 * serialization point: Dapr runs one turn at a time per actor id. Key read-only
 * actors by something with cardinality, and reserve true singletons for things
 * that should serialize."* Nothing about `/recipes` should serialize, so the id
 * is `recipeGroupsCollectionActorId(filter)` and there is one activation per
 * distinct filter. `ScopedCollectionActorBase` re-derives that hash from the
 * filter it is handed on every turn, so an activation addressed as one scope
 * cannot be driven with another.
 *
 * ## Free text narrows the index; it does not rank it
 *
 * `RecipeSearchActor` (§2.3) ranks recipes by `_ilike` and by
 * `recipe_vectors`, and a second, differently-*ranked* search over the same
 * catalog is how two lists start disagreeing about order. UI parity G26 adds
 * `term` here anyway, because the old `/recipes` page's one search box was a
 * filter on this list — name, description, or any version's name, `_ilike`,
 * still alphabetical, still paged with a total. A filter keeps the index's
 * order, so there is still only one ranking.
 *
 * ## Newest first, unless asked for by name
 *
 * UI parity #15: the old page ordered by `created_at desc`
 * (`82450ad1:src/hooks/useOptimizedRecipeGroupSearch.ts`), and the first cut
 * of this actor ordered by name, which nobody decided. `filter.orderBy`
 * (`RecipeGroupOrder`) now picks: `NEWEST` (the default) is
 * `coalesce(created_at, 'epoch') desc, id desc` — the column is nullable, and
 * a keyset cursor's `sort` may not be null, so a group with no timestamp
 * sorts as the oldest — and `NAME` is the alphabetical order, `name asc, id
 * asc`. Both are keysets with an id tie-break, so groups created in the same
 * instant (a seed, a migration) page without skips or repeats.
 *
 * ## Visibility (X15 / D22)
 *
 * `recipe_groups` has no privacy column; its *versions* do. A group is listed
 * for a viewer when they created it or can see at least one version in it
 * (`recipeVisibleSql`), its `recipeCount` counts only those, and the term
 * matches only their names — so a private recipe never surfaces a group, a
 * count or a name to anyone else. `ingredientUses` (an item's "Used in
 * Recipes") lists only the lines of recipes the viewer may see.
 */
import type {
  ActorCategory,
  CappedList,
  Ctx,
  ItemRef,
  Page,
  PageArgs,
  RecipeBaseSpiritCountDto,
  RecipeCategory,
  RecipeGroupDto,
  RecipeGroupOrder,
  RecipeGroupsCollectionActorInterface,
  RecipeGroupsFilter,
  RecipeIngredientDto,
  RecipeIngredientUsesFilter,
} from "@cellar-assistant/contracts";
import {
  BAR_KIND_KEYS,
  BAR_KINDS,
  COMMUNITY_PICK_MIN_NET,
  ITEM_TYPES,
  isBarKind,
  isItemType,
  mapPage,
  normalizeRecipeGroupOrder,
  normalizeRecipeGroupTerm,
  RECIPE_CATEGORIES,
  RECIPE_GROUP_TERM_MAX_LENGTH,
  REVERSE_EDGE_CAP,
  RecipeGroupsCollectionActorDescriptor,
  recipeGroupsCollectionActorId,
  recipeIngredientUsesActorId,
  requireReverseEdgeBatch,
  ValidationError,
} from "@cellar-assistant/contracts";
import { recipeIngredients } from "@cellar-assistant/db";
import { inArray, type SQL, sql } from "@cellar-assistant/db/orm";
import type { KeysetCursor, PageScope } from "../lib/collection-actor-base.ts";
import { ScopedCollectionActorBase } from "../lib/collection-actor-base.ts";
import {
  keysetOrder,
  keysetWhere,
  toIso,
  uuidArray,
} from "../lib/collection-sql.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { ingredientRowToDto } from "../lib/recipe-ingredients.ts";
import {
  type RecipeScope,
  recipeRefVisibleSql,
  recipeScope,
  recipeVisibleSql,
} from "../lib/recipe-visibility.ts";
import { escapeLike } from "./brand-search-actor.ts";

type GroupRow = {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly category: string;
  readonly base_spirit: string | null;
  readonly tags: string[] | null;
  readonly image_url: string | null;
  readonly created_by_id: string | null;
  readonly canonical_recipe_id: string | null;
  /** F-88: `communityPickOf` in SQL, named only when the viewer may see it. */
  readonly community_pick_id: string | null;
  readonly recipe_count: string | number;
  readonly created_at: Date | string | null;
  readonly updated_at: Date | string | null;
  /** `NEWEST`'s ordering value as Postgres text, microseconds and all. */
  readonly sort_key: string;
};

const isRecipeCategory = (value: string): value is RecipeCategory =>
  (RECIPE_CATEGORIES as readonly string[]).includes(value);

const ID = sql`g.id`;

/**
 * Each order's keyset: the ordering expression, its cast for the cursor half
 * of the comparison, and its direction. The cursor's `sort` for `NEWEST` is
 * `sort_key` — the expression as Postgres text — not the DTO's `createdAt`,
 * which `toIso` cuts to milliseconds: a cursor a microsecond early would
 * repeat a row, one a microsecond late would skip it.
 */
const ORDERS = {
  NEWEST: {
    sort: sql`coalesce(g.created_at, 'epoch'::timestamptz)`,
    cast: "timestamptz",
    direction: "desc",
    cursorOf: (row: GroupRow) => ({ sort: row.sort_key, id: row.id }),
  },
  NAME: {
    sort: sql`g.name`,
    cast: "text",
    direction: "asc",
    cursorOf: (row: GroupRow) => ({ sort: row.name, id: row.id }),
  },
} as const satisfies Record<
  RecipeGroupOrder,
  {
    sort: SQL;
    cast: "timestamptz" | "text";
    direction: "asc" | "desc";
    cursorOf: (row: GroupRow) => KeysetCursor;
  }
>;

/** What `sort_key` renders as: Postgres' own `timestamptz` text. */
const TIMESTAMP_TEXT = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/;

/**
 * A `NEWEST` cursor must carry a timestamp. One minted under `NAME` (a
 * client that switched order and kept its cursor) would otherwise reach
 * Postgres as `'Negroni'::timestamptz` and fail there, as an opaque database
 * error instead of a `VALIDATION`.
 */
const requireCursorFor = (
  orderBy: RecipeGroupOrder,
  after: KeysetCursor | null,
): KeysetCursor | null => {
  if (
    after !== null &&
    orderBy === "NEWEST" &&
    !TIMESTAMP_TEXT.test(after.sort)
  ) {
    throw new ValidationError(
      "this cursor is not from a newest-first recipeGroups page; " +
        "start again without `after` after changing `orderBy`",
    );
  }
  return after;
};

/**
 * X14: the `base_spirit` values one filter value matches. A bar kind matches
 * itself and the narrower kinds under it — "whiskey" finds the bourbon, rye,
 * Scotch and Irish groups, as a whiskey bottle would serve them — and
 * anything else (a value written before X14) matches only itself.
 */
export const baseSpiritMatches = (value: string): string[] =>
  isBarKind(value)
    ? [
        value,
        ...BAR_KIND_KEYS.filter(
          (kind) => (BAR_KINDS[kind] as { parent?: string }).parent === value,
        ),
      ]
    : [value];

export class RecipeGroupsCollectionActor
  extends ScopedCollectionActorBase<RecipeGroupsFilter>
  implements RecipeGroupsCollectionActorInterface
{
  static readonly category: ActorCategory =
    RecipeGroupsCollectionActorDescriptor.category;

  protected keyFor(filter: RecipeGroupsFilter): string {
    return recipeGroupsCollectionActorId(filter);
  }

  /**
   * UI parity G11 — the old `{wine,sake,tea}.recipe_ingredients { recipe … }`
   * for every item a page shows, in one statement: the rows naming each item,
   * by recipe name, windowed to {@link REVERSE_EDGE_CAP} per item. Recipes are
   * catalog data (B6: any signed-in viewer), so `keyedBatch`'s signed-in check
   * is the whole of the rule.
   */
  async ingredientUses(
    ctx: Ctx,
    filter: RecipeIngredientUsesFilter,
  ): Promise<readonly CappedList<RecipeIngredientDto>[]> {
    requireReverseEdgeBatch(filter.refs, "ingredientUses refs");
    for (const ref of filter.refs) {
      if (!isItemType(ref.type)) {
        throw new ValidationError(`not an item type: ${ref.type}`);
      }
    }
    return await this.keyedBatch(
      ctx,
      recipeIngredientUsesActorId(filter),
      async () => {
        if (filter.refs.length === 0) return [];
        const visible = recipeVisibleSql(await recipeScope(this.db, ctx));
        const arc = ARCS.recipeIngredients;
        const matches = ITEM_TYPES.flatMap((type) => {
          const ids = filter.refs
            .filter((ref) => ref.type === type)
            .map((ref) => ref.id);
          return ids.length === 0
            ? []
            : [
                sql`${arc.column(type, "ri")} = any(${uuidArray(ids, "item id")})`,
              ];
        });
        const partition = sql`${arc.typeExpr("ri")}, ${arc.idExpr("ri")}`;
        // Two statements: the window picks the ids (and counts), then Drizzle
        // reads those rows typed, so the row → DTO mapping is `RecipeActor`'s.
        const { rows: picked } = await this.db.execute<{
          readonly id: string;
          readonly total: number;
        }>(sql`
          select id, total from (
            select ri.id,
                   row_number() over (
                     partition by ${partition}
                     order by r.name asc, r.id asc, ri.id asc
                   ) as rn,
                   (count(*) over (partition by ${partition}))::int as total
            from public.recipe_ingredients ri
            join public.recipes r on r.id = ri.recipe_id
            where (${sql.join(matches, sql` or `)}) and ${visible}
          ) ranked
          where rn <= ${REVERSE_EDGE_CAP}
          order by rn
        `);
        const order = new Map(picked.map((row, index) => [row.id, index]));
        const totals = new Map(picked.map((row) => [row.id, row.total]));
        const rows =
          picked.length === 0
            ? []
            : (
                await this.db
                  .select()
                  .from(recipeIngredients)
                  .where(
                    inArray(
                      recipeIngredients.id,
                      picked.map((row) => row.id),
                    ),
                  )
              )
                .map((row) => ({ row, total: totals.get(row.id) ?? 0 }))
                .sort(
                  (a, b) =>
                    (order.get(a.row.id) ?? 0) - (order.get(b.row.id) ?? 0),
                );

        const byRef = new Map<
          string,
          { nodes: RecipeIngredientDto[]; total: number }
        >();
        for (const { row, total } of rows) {
          const dto = ingredientRowToDto(row);
          const key = `${dto.ref.type}:${dto.ref.id}`;
          const bucket = byRef.get(key) ?? { nodes: [], total: Number(total) };
          bucket.nodes.push(dto);
          byRef.set(key, bucket);
        }
        return filter.refs.map((ref: ItemRef) => {
          const bucket = byRef.get(`${ref.type}:${ref.id}`);
          return {
            nodes: bucket?.nodes ?? [],
            totalCount: bucket?.total ?? 0,
          };
        });
      },
    );
  }

  async list(
    ctx: Ctx,
    filter: RecipeGroupsFilter,
    page: PageArgs,
  ): Promise<Page<RecipeGroupDto>> {
    const term = normalizeRecipeGroupTerm(filter.term);
    if (term !== null && term.length > RECIPE_GROUP_TERM_MAX_LENGTH) {
      throw new ValidationError(
        `term must be at most ${RECIPE_GROUP_TERM_MAX_LENGTH} characters`,
      );
    }
    const order = ORDERS[normalizeRecipeGroupOrder(filter.orderBy)];
    const scope = await recipeScope(this.db, ctx);
    return mapPage(
      await this.paged<GroupRow>(
        ctx,
        filter,
        page,
        (after, limit) => this.#read(filter, scope, after, limit),
        order.cursorOf,
        () => this.#scope(filter, scope),
      ),
      (row): RecipeGroupDto => {
        if (!isRecipeCategory(row.category)) {
          throw new ValidationError(
            `recipe_groups.category ${JSON.stringify(row.category)} is not a RecipeCategory`,
          );
        }
        return {
          id: row.id,
          name: row.name,
          description: row.description,
          category: row.category,
          baseSpirit: row.base_spirit,
          tags: row.tags ?? [],
          imageUrl: row.image_url,
          createdById: row.created_by_id,
          canonicalRecipeId: row.canonical_recipe_id,
          communityPickId: row.community_pick_id,
          recipeCount: Number(row.recipe_count),
          createdAt: toIso(row.created_at),
          updatedAt: toIso(row.updated_at),
        };
      },
    );
  }

  /**
   * F-114: the kind chips' counts. One `group by` over the list's own scope
   * (visibility, category, term — never `baseSpirit`, which would leave one
   * chip), then each bar kind with narrower kinds present gets their sum, so
   * a chip's count is what selecting it lists ({@link baseSpiritMatches}).
   */
  async baseSpiritCounts(
    ctx: Ctx,
    filter: RecipeGroupsFilter,
  ): Promise<readonly RecipeBaseSpiritCountDto[]> {
    const term = normalizeRecipeGroupTerm(filter.term);
    if (term !== null && term.length > RECIPE_GROUP_TERM_MAX_LENGTH) {
      throw new ValidationError(
        `term must be at most ${RECIPE_GROUP_TERM_MAX_LENGTH} characters`,
      );
    }
    return await this.batch(ctx, filter, [], async () => {
      const scope = await recipeScope(this.db, ctx);
      const { from, where } = this.#scope(
        { ...filter, baseSpirit: null },
        scope,
      );
      const { rows } = await this.db.execute<{
        readonly base_spirit: string;
        readonly n: number | string;
      }>(sql`
        select g.base_spirit, count(*) as n
        from ${from}
        where ${where} and g.base_spirit is not null
        group by g.base_spirit
      `);
      const exact = new Map(
        rows.map((row) => [row.base_spirit, Number(row.n)]),
      );
      const kinds = new Set(exact.keys());
      for (const kind of BAR_KIND_KEYS) {
        const parent = (BAR_KINDS[kind] as { parent?: string }).parent;
        if (parent !== undefined && exact.has(kind)) kinds.add(parent);
      }
      return [...kinds]
        .map((baseSpirit) => ({
          baseSpirit,
          count: baseSpiritMatches(baseSpirit).reduce(
            (sum, value) => sum + (exact.get(value) ?? 0),
            0,
          ),
        }))
        .sort(
          (a, b) =>
            b.count - a.count || a.baseSpirit.localeCompare(b.baseSpirit),
        );
    });
  }

  /** Shared by the page and its `count(*)` — see `PageScope`. */
  #scope(filter: RecipeGroupsFilter, scope: RecipeScope): PageScope {
    const visible = recipeVisibleSql(scope);
    const viewer =
      scope.kind === "viewer"
        ? sql`g.created_by_id = ${scope.viewer}::uuid or `
        : sql``;
    const listed =
      scope.kind === "everything"
        ? sql`true`
        : sql`(${viewer}exists (select 1 from public.recipes r
                     where r.recipe_group_id = g.id and ${visible}))`;
    const category =
      filter.category == null
        ? sql`true`
        : sql`g.category = ${filter.category}::recipe_category`;
    const baseSpirit =
      filter.baseSpirit == null
        ? sql`true`
        : sql`g.base_spirit in (${sql.join(
            baseSpiritMatches(filter.baseSpirit).map((value) => sql`${value}`),
            sql`, `,
          )})`;
    // G26: the old page's one search box — name, description, or any
    // version's name. `escape '\\'` so a `%` or `_` someone typed is a
    // literal, as `RecipeSearchActor` and `BrandSearchActor` do it.
    const term = normalizeRecipeGroupTerm(filter.term);
    const pattern =
      term === null
        ? null
        : sql`public.fold_accents(${`%${escapeLike(term)}%`})`;
    const text =
      pattern === null
        ? sql`true`
        : sql`(public.fold_accents(g.name) ilike ${pattern} escape '\\'
            or public.fold_accents(coalesce(g.description, '')) ilike ${pattern} escape '\\'
            or exists (select 1 from public.recipes r
                        where r.recipe_group_id = g.id
                          and ${visible}
                          and public.fold_accents(r.name) ilike ${pattern} escape '\\'))`;
    return {
      from: sql`public.recipe_groups g`,
      where: sql`${listed} and ${category} and ${baseSpirit} and ${text}`,
    };
  }

  async #read(
    filter: RecipeGroupsFilter,
    scope: RecipeScope,
    after: KeysetCursor | null,
    limit: number,
  ): Promise<readonly GroupRow[]> {
    const orderBy = normalizeRecipeGroupOrder(filter.orderBy);
    const { sort, cast, direction } = ORDERS[orderBy];
    const cursor = requireCursorFor(orderBy, after);
    const { from, where } = this.#scope(filter, scope);
    const { rows } = await this.db.execute<GroupRow>(sql`
      select g.id, g.name, g.description, g.category::text as category,
             g.base_spirit, g.tags, g.image_url, g.created_by_id,
             -- X15: named only when the viewer may see it.
             case when exists (
               select 1 from public.recipes r
               where r.id = g.canonical_recipe_id and ${recipeVisibleSql(scope)}
             ) then g.canonical_recipe_id end as canonical_recipe_id,
             -- F-88 / MC-pick: communityPickOf (recipe-group-actor.ts)
             -- over the whole group — net votes from people other than the
             -- version's author, at least the floor, never a draft, the
             -- oldest winning a tie — then named only when visible (X15).
             (select pick.id from (
                select pr.id from public.recipes pr
                cross join lateral (
                  select coalesce(sum(
                           case when v.vote_type = 'upvote' then 1 else -1 end
                         ), 0) as net
                  from public.recipe_votes v
                  where v.recipe_id = pr.id
                    and v.user_id is distinct from pr.created_by_id
                ) votes
                where pr.recipe_group_id = g.id
                  and not pr.is_draft
                  and votes.net >= ${COMMUNITY_PICK_MIN_NET}
                order by votes.net desc, pr.created_at asc, pr.id asc
                limit 1
              ) pick
              where ${recipeRefVisibleSql(scope, sql`pick.id`)}
             ) as community_pick_id,
             g.created_at, g.updated_at,
             (${ORDERS.NEWEST.sort})::text as sort_key,
             (select count(*) from public.recipes r
               where r.recipe_group_id = g.id
                 and ${recipeVisibleSql(scope)}) as recipe_count
      from ${from}
      where ${where}
        and ${keysetWhere(cursor, sort, ID, cast, direction)}
      order by ${keysetOrder(sort, ID, direction)}
      limit ${limit}
    `);
    return rows;
  }
}
