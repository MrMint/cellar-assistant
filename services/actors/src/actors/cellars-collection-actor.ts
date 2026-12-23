/**
 * `CellarsCollectionActor(viewerId)` — C3 (migration plan §2.2).
 *
 * > | `CellarsCollectionActor(viewerId)` | `/cellars`: mine, co-owned,
 * > friends' visible | ids |
 *
 * ## Why this returns ids
 *
 * §1.5: *"Ids for owned lists whose entity actors are cheap and likely warm."*
 * A cellar's entity actor is keyed by exactly the id this list produces,
 * `CellarActor.get` answers from an aggregate loaded on activate, and the
 * `/cellars` card wants `itemCount` — which only that actor computes. So the
 * page is uuids and `services/api` fans them out through the `Cellar` DataLoader,
 * one batch per page.
 *
 * ## The visibility predicate is `canSee` (§1.6), written in SQL
 *
 * Keyset paging means the filter has to be in the `where` clause: a page of 20
 * cannot be assembled by reading rows and discarding the invisible ones without
 * either over-reading or returning short pages. So `canSee`'s four branches are
 * transcribed into SQL here, in the same order, and
 * `cellars-collection-actor.test.ts` pins the transcription against the policy
 * function itself for owner, co-owner, friend and stranger — the §1.6 trio plus
 * the branch a cellar has and a tier list does not.
 *
 * ## Order: yours first, then by recent activity (decision D13)
 *
 * The page used to be newest-*created* first, so a cellar you filled last
 * night sat below an empty one you made this morning, and a stranger's PUBLIC
 * cellar could sit between two of your own. It is now cellars you created or
 * co-own first, then everything else, each by **last activity**: the newest of
 * the cellar's own creation, any bottle's add or change (`cellar_items.updated_at`
 * is stamped by the shared trigger, so opening, the remaining slider and
 * finishing all count) and any check-in on its bottles. {@link SORT_KEY} folds
 * both into one `text` key so the keyset cursor stays a `(sort, id)` pair.
 * Activity moves, so a cellar that changes between two page reads can move
 * past the cursor; the next full read puts it back in its place.
 *
 * The one input the SQL cannot derive is friendship, because §1.6's `isFriend`
 * *"answers a question of fact, not of permission"* and deliberately does not
 * short-circuit for admin. `friendshipsOf` reads it in one round trip for the
 * whole page (B4: match either direction, because between the two calls of an
 * acceptance only one row exists).
 *
 * ## What "visible" includes, and how that differs from §2.2
 *
 * §2.2 says "mine, co-owned, friends' visible". `canSee` is a superset: it also
 * returns a **stranger's PUBLIC cellar**. That is what `/cellars` shows today —
 * `public_cellars.yaml` grants role `user` exactly these four branches and the
 * page renders the filter unmodified — so narrowing it would drop cellars a
 * user can see right now.
 *
 * D2 took that decision as **sections** rather than a narrower set: `list`
 * takes an optional `section` (`MINE` / `FRIENDS` / `DISCOVER`,
 * `lib/collection-sections.ts`), a partition of the visible set, and the
 * `/cellars` page asks for each in turn — so a stranger's PUBLIC cellar
 * still shows, under Discover, and can never sit among the viewer's own.
 */
import type {
  ActorCategory,
  BottleSearchDto,
  BottleSearchHit,
  BottleSearchInput,
  CappedList,
  CellarItemDto,
  CellarItemSort,
  CellarItemStatus,
  CellarSearchMatch,
  CellarSearchMeaning,
  CellarsCollectionActorInterface,
  CollectionSection,
  CollectionStatsDto,
  Ctx,
  DrinkTonightArgs,
  DrinkTonightDto,
  ItemRef,
  ItemType,
  ItemTypeCountsDto,
  Page,
  PageArgs,
  TonightBottle,
  ViewerItemGroupPage,
  ViewerItemGroupsArgs,
} from "@cellar-assistant/contracts";
import {
  BOTTLE_SEARCH_RESULT_CAP,
  CellarsCollectionActorDescriptor,
  COLLECTION_SECTIONS,
  ConflictError,
  cellarsSectionActorId,
  DRINK_TONIGHT_MAX,
  emptyPage,
  ForbiddenError,
  ITEM_TYPES,
  isItemType,
  mapPage,
  offsetPage,
  pickTonight,
  REVERSE_EDGE_CAP,
  requireReverseEdgeBatch,
  ValidationError,
} from "@cellar-assistant/contracts";
import { cellarItems } from "@cellar-assistant/db";
import {
  aliasedTable,
  desc,
  inArray,
  type SQL,
  sql,
} from "@cellar-assistant/db/orm";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { absentRow } from "../lib/actor-base.ts";
import { cellarOwnedBySql } from "../lib/cellar-ownership.ts";
import {
  CELLAR_CLOSE_NAME_THRESHOLD,
  CELLAR_NAME_THRESHOLD,
  groupInOrder,
  nameScores,
  narrowCandidates,
} from "../lib/cellar-search.ts";
import type { KeysetCursor, PageScope } from "../lib/collection-actor-base.ts";
import { ViewerCollectionActorBase } from "../lib/collection-actor-base.ts";
import {
  requireSection,
  sectionedVisibleWhere,
} from "../lib/collection-sections.ts";
import { keysetOrder, keysetWhere, uuidArray } from "../lib/collection-sql.ts";
import { actorDb, type DbOrTx } from "../lib/db.ts";
import { daprEmbedQuery, type EmbedQuery } from "../lib/embedding-client.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { ITEM_TABLES } from "../lib/item-bindings.ts";
import { requireUuid } from "../lib/uuid.ts";
import { vectorDistances } from "../lib/vectors.ts";
import { type VisibleRow, visibleWhere } from "../lib/visibility-sql.ts";
import { escapeLike } from "./brand-search-actor.ts";
import {
  byKey,
  byName,
  candidatesOf,
  cellarItemDtoFrom,
  finishedDesc,
  instantDesc,
  KEYED_SORTS,
  type KeyedSort,
  STYLE_COLUMN,
  sorted,
  toGroups,
  toItemDto,
} from "./cellar-actor.ts";

type CellarIdRow = { readonly id: string; readonly sort_key: string };

type BottleRow = {
  readonly cellar_item_id: string;
  readonly cellar_id: string;
  readonly cellar_name: string;
  readonly item_type: string | null;
  readonly item_id: string;
  readonly item_name: string;
  readonly bottle_count: number;
  readonly total: number;
};

/**
 * `findBottles`' typo rule: the item search's lexical threshold
 * (`LEXICAL_THRESHOLD`), so a misspelling finds your bottle exactly when it
 * would find the item.
 */
export const BOTTLE_NAME_SIMILARITY = 0.5;

/** Home's Continue shelf: newest-opened first (`ci` is `cellar_items`). */
const OPENED = sql`ci.open_at`;
const BOTTLE_ID = sql`ci.id`;

type ContainingRow = {
  readonly cellar_id: string;
  readonly item_type: string | null;
  readonly item_id: string;
  readonly total: number;
};

/** `ci.<type>_id = any(<ids>)` per item type present in `refs`. */
const bottleMatch = (refs: readonly ItemRef[]): SQL =>
  sql.join(
    ITEM_TYPES.flatMap((type) => {
      const ids = refs.filter((ref) => ref.type === type).map((r) => r.id);
      return ids.length === 0
        ? []
        : [
            sql`${ARCS.cellarItems.column(type, "ci")} = any(${uuidArray(ids, "item id")})`,
          ];
    }),
    sql` or `,
  );

/** Where `canSee`'s inputs live in this collection's query (`c` is `cellars`). */
const CELLAR_ROW: VisibleRow = {
  createdBy: sql`c.created_by_id`,
  privacy: sql`c.privacy`,
  coOwnedCellarId: sql`c.id`,
};

/** Cellars `viewer` created or co-owns (`c` is `cellars`). Privacy plays no part. */
const ownedBy = (viewer: string): SQL => cellarOwnedBySql(viewer, "c");

/**
 * The newest thing that happened in cellar `c`: its creation, a bottle added
 * or changed, or a check-in on one of its bottles.
 *
 * A LATERAL probe per visible cellar, so the cost follows the cellars the
 * viewer can see rather than every bottle and check-in in the database (the
 * first version grouped both tables whole on every read). Each probe is
 * `idx_cellar_items_cellar_id` for the bottles, then an index-only scan of
 * `idx_check_ins_cellar_item_id_created_at` per bottle — that index exists
 * for this (migration `20261008151737_check_ins_cellar_item_activity`, which
 * has the measurements); without it every probe would scan `check_ins` whole.
 * It still computes the activity of every visible cellar to sort them, so a
 * world of many PUBLIC cellars would want a maintained `last_activity_at`.
 */
const ACTIVITY = sql`greatest(c.created_at, a.bottle_at, a.check_in_at)`;
const ACTIVITY_JOIN = sql`
  left join lateral (
    select max(ci.updated_at) as bottle_at,
           max(k.created_at) as check_in_at
    from public.cellar_items ci
    left join public.check_ins k on k.cellar_item_id = ci.id
    where ci.cellar_id = c.id
  ) a on true`;

/**
 * `1|2026-10-07T18:04:05.123456` for one of yours, `0|…` for anyone else's:
 * fixed width, so a descending byte-wise (`collate "C"`) comparison is
 * "yours first, then newest activity". The collation is pinned because a
 * linguistic one may ignore the punctuation and still agree today by luck.
 */
const sortKeyOf = (viewer: string): SQL => sql`(
  (case when ${ownedBy(viewer)} then '1|' else '0|' end)
  || to_char(${ACTIVITY} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
)`;
const SORT_KEY = sql`s.sort_key collate "C"`;
const ID = sql`s.id`;

/** `itemGroups`' bottles, under the alias its clauses name. */
const BOTTLE = aliasedTable(cellarItems, "ci");

/** `CellarItemStatus`, as `CellarActor`'s own filter reads it (`ci`). */
const STATUS_WHERE: Record<CellarItemStatus, SQL> = {
  ACTIVE: sql`ci.empty_at is null`,
  EMPTY: sql`ci.empty_at is not null`,
  ALL: sql`true`,
  OPEN: sql`ci.empty_at is null
    and (ci.open_at is not null or ci.percentage_remaining < 100)`,
};

/** Of type `types` (all six when none is given), for a `cellar_items` alias. */
const typesWhere = (types: readonly ItemType[] | null | undefined): SQL => {
  if (types == null || types.length === 0) return sql`true`;
  return sql`(${sql.join(
    types.map((type) => {
      if (!isItemType(type)) {
        throw new ValidationError(`not an item type: ${String(type)}`);
      }
      return sql`${ARCS.cellarItems.column(type, "ci")} is not null`;
    }),
    sql` or `,
  )})`;
};

/** A bottle in the list, and how it answered a search (null without one). */
type Listed = {
  readonly dto: CellarItemDto;
  readonly match: CellarSearchMatch | null;
};
type Arranged = {
  readonly ordered: readonly Listed[];
  readonly meaning: CellarSearchMeaning;
};

/**
 * The viewer's score of each item they rated: `Item.myReview`'s, the latest. `item_reviews` holds one person's reviews,
 * read once by `idx_item_reviews_user_id`, not one probe an item.
 */
const myRatings = (viewer: string): SQL => sql`(
  select distinct on (item_type, item_id)
         ${ARCS.itemReviews.typeExpr("r")} as item_type,
         ${ARCS.itemReviews.idExpr("r")} as item_id,
         r.score::float8 as score
  from public.item_reviews r
  where r.user_id = ${viewer}::uuid
  order by item_type, item_id, r.updated_at desc
)`;

/** The columns of `shelf-life.ts`' `StyleFields`, per type it is asked for. */
const SHELF_STYLE = {
  WINE: "style",
  BEER: "style",
  SPIRIT: "type",
  SAKE: "category",
} as const satisfies Partial<Record<ItemType, string>>;
/** Coffee and tea never are a drink for tonight. */
const TONIGHT_TYPES = ["WINE", "BEER", "SPIRIT", "SAKE"] as const;

type TonightRow = {
  readonly skipped: number;
  readonly asked: boolean;
  readonly is_skipped: boolean;
  readonly item_type: string;
  readonly item_id: string;
} & (
  | { readonly id: null }
  | {
      readonly id: string;
      readonly cellar_id: string;
      readonly item_name: string;
      readonly style: string | null;
      readonly vintage_year: number | null;
      readonly is_open: boolean;
      readonly open_at: string | null;
      readonly packaged_on: string | null;
      readonly acquired_on: string | null;
      readonly drink_from: string | null;
      readonly drink_until: string | null;
      readonly created_at: string;
      readonly score: number | null;
    }
);

/** A `timestamptz` as ISO-8601, whatever the session's zone and date style. */
const isoText = (at: SQL): SQL =>
  sql`to_char(${at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export class CellarsCollectionActor
  extends ViewerCollectionActorBase<null>
  implements CellarsCollectionActorInterface
{
  static readonly category: ActorCategory =
    CellarsCollectionActorDescriptor.category;

  /** `itemGroups`' search phrase; injected, as `CellarActor`'s is. */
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

  /**
   * `/cellars` asks for its three sections at once, and Dapr runs one turn at
   * a time per actor id, so under the viewer's own id the three queued behind
   * each other. This actor holds no state (`null` aggregate, nothing cached
   * between turns), so the API may address one activation per section
   * instead: `cellarsSectionActorId` (`<viewerId>.<SECTION>`, in
   * `@cellar-assistant/contracts`), and the three run side by side.
   *
   * The check is still the viewer's: a sectioned key is accepted only when its
   * viewer half is `ctx.viewerId`. The plain viewer id still works for every
   * method.
   */
  protected override requireKey(ctx: Ctx): void {
    const viewer = ctx.viewerId;
    if (
      viewer !== null &&
      COLLECTION_SECTIONS.some(
        (section) => this.key === cellarsSectionActorId(viewer, section),
      )
    ) {
      return;
    }
    super.requireKey(ctx);
  }

  async list(
    ctx: Ctx,
    page: PageArgs,
    section?: CollectionSection | null,
  ): Promise<Page<string>> {
    const only = requireSection(section);
    return mapPage(
      await this.paged<CellarIdRow>(
        ctx,
        null,
        page,
        (after, limit) => this.#read(ctx, after, limit, only),
        (row) => ({ sort: row.sort_key, id: row.id }),
        () => this.#scope(ctx, only),
      ),
      (row) => row.id,
    );
  }

  /**
   * The `/search` landing line (UI parity G36, and the bug it fixes).
   *
   * The client used to sum `list`'s page, so a viewer's "items across
   * cellars" included every stranger's PUBLIC cellar and every friend's
   * FRIENDS one. The old page asked a narrower question
   * (`82450ad1:src/components/search/fragments.ts`): cellars the viewer
   * **created or co-owns** — privacy plays no part, because ownership is the
   * whole filter, and an admin gets their own numbers rather than the world's
   * (`bypassesPolicy` is about seeing rows, not about whose collection this
   * is).
   *
   * What it counts per type is decision D13's: **bottles still in the
   * cellar** (`empty_at is null`), the same thing every cellar card and the
   * cellar page's type bar count (`CellarDto.itemCounts`). The old line
   * counted distinct items whatever their bottles' state, so two bottles of
   * one wine read as 1 and a finished bottle still counted; that is the drift
   * D13 removed.
   *
   * Two statements, both bounded by the viewer's own cellars.
   */
  async stats(ctx: Ctx): Promise<CollectionStatsDto> {
    this.requireKey(ctx);
    const viewer = ctx.viewerId;
    if (viewer === null) throw new ForbiddenError("sign in to see your stats");

    const mine = ownedBy(viewer);

    const cellarRows = await this.db.execute<{ count: number }>(sql`
      select count(*)::int as count from public.cellars c where ${mine}
    `);

    const arc = ARCS.cellarItems;
    const perType = ITEM_TYPES.flatMap((type) => {
      const count = sql`count(${sql.identifier("ci")}.${sql.identifier(
        arc.columns[type].name,
      )})`;
      return [
        sql`${count}::int as ${sql.identifier(type)}`,
        // `CellarDto.openCount`'s rule: opened, or poured from.
        sql`(${count} filter (
            where ci.open_at is not null or ci.percentage_remaining < 100
          ))::int
          as ${sql.identifier(`${type}_open`)}`,
      ];
    });
    const itemRows = await this.db.execute<Record<string, number>>(sql`
      select ${sql.join(perType, sql`, `)}
      from public.cellar_items ci
      join public.cellars c on c.id = ci.cellar_id
      where ${mine} and ci.empty_at is null
    `);

    const counted = itemRows.rows[0];
    const countsOf = (suffix: string): ItemTypeCountsDto => {
      const byType = Object.fromEntries(
        ITEM_TYPES.map((type) => [
          type,
          Number(counted?.[`${type}${suffix}`] ?? 0),
        ]),
      ) as Record<ItemType, number>;
      return {
        total: ITEM_TYPES.reduce((sum, type) => sum + byType[type], 0),
        byType,
      };
    };
    return {
      cellarCount: Number(cellarRows.rows[0]?.count ?? 0),
      itemCounts: countsOf(""),
      openCounts: countsOf("_open"),
    };
  }

  /**
   * Home's Continue shelf (X10): the viewer's open bottles across every
   * cellar they created or co-own (`ownedBy` — `stats`'s set; a friend's
   * open bottle is not yours to pour), newest opened first.
   *
   * Two statements: the keyset page of ids, then those rows whole, shaped by
   * `CellarActor`'s own mapper so a bottle reads the same from either actor.
   */
  async openBottles(ctx: Ctx, page: PageArgs): Promise<Page<CellarItemDto>> {
    const ids = await this.paged<CellarIdRow>(
      ctx,
      null,
      page,
      (after, limit) => this.#readOpen(ctx, after, limit),
      (row) => ({ sort: row.sort_key, id: row.id }),
      () => this.#openScope(ctx),
    );
    const wanted = ids.entries.map((entry) => entry.node.id);
    if (wanted.length === 0) return { ...ids, entries: [] };
    const rows = await this.db
      .select()
      .from(cellarItems)
      .where(inArray(cellarItems.id, wanted));
    const byId = new Map(rows.map((row) => [row.id, row]));
    const entries = ids.entries.flatMap(({ cursor, node }) => {
      const row = byId.get(node.id);
      // Gone between the two reads: drop it rather than fail the shelf.
      return row === undefined
        ? []
        : [{ cursor, node: cellarItemDtoFrom(row) }];
    });
    return { ...ids, entries };
  }

  /** Shared by the open-bottles page and its `count(*)` — see `PageScope`. */
  #openScope(ctx: Ctx): PageScope {
    const viewer = ctx.viewerId;
    return {
      from: sql`public.cellar_items ci join public.cellars c on c.id = ci.cellar_id`,
      where:
        viewer === null
          ? sql`false`
          : sql`${ownedBy(viewer)} and ci.open_at is not null and ci.empty_at is null`,
    };
  }

  async #readOpen(
    ctx: Ctx,
    after: KeysetCursor | null,
    limit: number,
  ): Promise<readonly CellarIdRow[]> {
    const { from, where } = this.#openScope(ctx);
    const { rows } = await this.db.execute<CellarIdRow>(sql`
      select ci.id, (${OPENED})::text as sort_key
      from ${from}
      where ${where}
        and ${keysetWhere(after, OPENED, BOTTLE_ID, "timestamptz", "desc")}
      order by ${keysetOrder(OPENED, BOTTLE_ID, "desc")}
      limit ${limit}
    `);
    return rows;
  }

  /**
   * UI parity G9 — the old item page's
   * `cellar_items(where: {empty_at: {_is_null: true}}) { cellar { … } }`,
   * minus its leak: only cellars `#visibilityClause` admits, the clause `list`
   * pages by. One statement for the batch, one row per (item, cellar) however
   * many bottles of it the cellar holds, by cellar name, capped per item.
   */
  async containing(
    ctx: Ctx,
    refs: readonly ItemRef[],
  ): Promise<readonly CappedList<string>[]> {
    requireReverseEdgeBatch(refs, "containing refs");
    for (const ref of refs) {
      if (!isItemType(ref.type)) {
        throw new ValidationError(`not an item type: ${ref.type}`);
      }
    }
    return await this.batch(ctx, null, [], async () => {
      if (refs.length === 0) return [];
      const arc = ARCS.cellarItems;
      const visible = await this.#visibilityClause(ctx);
      const { rows } = await this.db.execute<ContainingRow>(sql`
        select cellar_id, item_type, item_id, total from (
          select c.id as cellar_id, c.name, held.item_type, held.item_id,
                 row_number() over (
                   partition by held.item_type, held.item_id
                   order by c.name asc, c.id asc
                 ) as rn,
                 (count(*) over (
                   partition by held.item_type, held.item_id
                 ))::int as total
          from (
            select distinct ci.cellar_id,
                   ${arc.typeExpr("ci")} as item_type,
                   ${arc.idExpr("ci")} as item_id
            from public.cellar_items ci
            where ci.empty_at is null and (${bottleMatch(refs)})
          ) held
          join public.cellars c on c.id = held.cellar_id
          where ${visible}
        ) ranked
        where rn <= ${REVERSE_EDGE_CAP}
        order by rn
      `);
      const byRef = new Map<string, { nodes: string[]; total: number }>();
      for (const row of rows) {
        if (row.item_type === null) {
          throw new ConflictError(
            `a cellar_items row in ${row.cellar_id} names no item`,
          );
        }
        const key = `${row.item_type}:${row.item_id}`;
        const bucket = byRef.get(key) ?? { nodes: [], total: row.total };
        bucket.nodes.push(row.cellar_id);
        byRef.set(key, bucket);
      }
      return refs.map((ref) => {
        const bucket = byRef.get(`${ref.type}:${ref.id}`);
        return { nodes: bucket?.nodes ?? [], totalCount: bucket?.total ?? 0 };
      });
    });
  }

  /**
   * X09 — the cellars "Your bottles" come from: per ref, the viewer's own
   * cellars (created or co-owned — `ownedBy`, as `stats` counts; privacy plays
   * no part) holding a bottle of it, a finished one too when
   * `includeFinished`. One statement for the batch, one row per (item,
   * cellar) however many bottles, by cellar name, capped per item. Ids,
   * hydrated by `CellarActor.bottlesOf`, which re-checks visibility.
   */
  async ownContaining(
    ctx: Ctx,
    refs: readonly ItemRef[],
    includeFinished?: boolean | null,
  ): Promise<readonly CappedList<string>[]> {
    requireReverseEdgeBatch(refs, "ownContaining refs");
    for (const ref of refs) {
      if (!isItemType(ref.type)) {
        throw new ValidationError(`not an item type: ${ref.type}`);
      }
    }
    const none = refs.map(() => ({ nodes: [], totalCount: 0 }));
    return await this.batch(ctx, null, none, async () => {
      const viewer = ctx.viewerId;
      if (refs.length === 0 || viewer === null) return none;
      const arc = ARCS.cellarItems;
      const live =
        includeFinished === true ? sql`true` : sql`ci.empty_at is null`;
      const { rows } = await this.db.execute<ContainingRow>(sql`
        select cellar_id, item_type, item_id, total from (
          select c.id as cellar_id, c.name, held.item_type, held.item_id,
                 row_number() over (
                   partition by held.item_type, held.item_id
                   order by c.name asc, c.id asc
                 ) as rn,
                 (count(*) over (
                   partition by held.item_type, held.item_id
                 ))::int as total
          from (
            select distinct ci.cellar_id,
                   ${arc.typeExpr("ci")} as item_type,
                   ${arc.idExpr("ci")} as item_id
            from public.cellar_items ci
            where ${live} and (${bottleMatch(refs)})
          ) held
          join public.cellars c on c.id = held.cellar_id
          where ${ownedBy(viewer)}
        ) ranked
        where rn <= ${REVERSE_EDGE_CAP}
        order by rn
      `);
      const byRef = new Map<string, { nodes: string[]; total: number }>();
      for (const row of rows) {
        if (row.item_type === null) {
          throw new ConflictError(
            `a cellar_items row in ${row.cellar_id} names no item`,
          );
        }
        const key = `${row.item_type}:${row.item_id}`;
        const bucket = byRef.get(key) ?? { nodes: [], total: row.total };
        bucket.nodes.push(row.cellar_id);
        byRef.set(key, bucket);
      }
      return refs.map((ref) => {
        const bucket = byRef.get(`${ref.type}:${String(ref.id).toLowerCase()}`);
        return { nodes: bucket?.nodes ?? [], totalCount: bucket?.total ?? 0 };
      });
    });
  }

  /**
   * X12 — "Your bottles" in universal search: what the viewer *has*, by name.
   *
   * The set is `stats`' — cellars the viewer created or co-owns, privacy
   * playing no part — and only bottles still in them (`empty_at is null`).
   * A bottle matches when its item's name contains the term or, for a typo,
   * scores {@link BOTTLE_NAME_SIMILARITY} or better on pg_trgm's
   * `strict_word_similarity` (the item search's lexical rule). No operator
   * and no index: the scan is bounded by one person's cellars, which is
   * small, and the answer needs no embedding, so it is the same with or
   * without an AI provider.
   *
   * One hit per item per cellar, with how many open bottles of it the cellar
   * holds; a tap opens the one already opened, else the oldest. Ordered:
   * the exact name, then names that start with the term, then similarity,
   * then name and cellar name — and `id`s, so the order is total.
   */
  async findBottles(
    ctx: Ctx,
    input: BottleSearchInput,
  ): Promise<BottleSearchDto> {
    this.requireKey(ctx);
    const viewer = ctx.viewerId;
    if (viewer === null) throw new ForbiddenError("sign in to search bottles");
    const term = input.term.trim();
    if (term === "") {
      throw new ValidationError(
        "a bottle search needs something to search for",
      );
    }
    const limit = input.limit ?? BOTTLE_SEARCH_RESULT_CAP;
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > BOTTLE_SEARCH_RESULT_CAP
    ) {
      throw new ValidationError(
        `limit must be an integer in [1, ${BOTTLE_SEARCH_RESULT_CAP}], got ${limit}`,
      );
    }

    const arc = ARCS.cellarItems;
    const alias = (type: ItemType) =>
      sql.identifier(`it_${type.toLowerCase()}`);
    const joins = sql.join(
      ITEM_TYPES.map(
        (type) =>
          sql`left join ${ITEM_TABLES[type]} ${alias(type)}
                on ${alias(type)}.id = ${arc.column(type, "ci")}`,
      ),
      sql` `,
    );
    const name = sql`coalesce(${sql.join(
      ITEM_TYPES.map((type) => sql`${alias(type)}.name`),
      sql`, `,
    )})`;
    const contains = `%${escapeLike(term)}%`;
    const startsWith = `${escapeLike(term)}%`;

    const { rows } = await this.db.execute<BottleRow>(sql`
      with mine as (
        select ci.id, ci.cellar_id, ci.open_at, ci.created_at,
               ${arc.typeExpr("ci")} as item_type,
               ${arc.idExpr("ci")} as item_id,
               ${name} as item_name
        from public.cellar_items ci
        join public.cellars c on c.id = ci.cellar_id
        ${joins}
        where ${ownedBy(viewer)} and ci.empty_at is null
      ),
      matched as (
        select m.*,
               strict_word_similarity(public.fold_accents(${term}), public.fold_accents(m.item_name))::float8 as sim
        from mine m
        where m.item_name is not null
          and (public.fold_accents(m.item_name) ilike public.fold_accents(${contains}) escape '\\'
               or strict_word_similarity(public.fold_accents(${term}), public.fold_accents(m.item_name))
                  >= ${BOTTLE_NAME_SIMILARITY})
      ),
      grouped as (
        select m.cellar_id, m.item_type, m.item_id,
               min(m.item_name) as item_name,
               (array_agg(m.id order by (m.open_at is null), m.created_at, m.id))[1]
                 as cellar_item_id,
               count(*)::int as bottle_count,
               max(m.sim) as sim,
               bool_or(lower(public.fold_accents(m.item_name)) = lower(public.fold_accents(${term}))) as exact,
               bool_or(public.fold_accents(m.item_name) ilike public.fold_accents(${startsWith}) escape '\\') as prefix
        from matched m
        group by m.cellar_id, m.item_type, m.item_id
      )
      select g.cellar_item_id, g.cellar_id, c.name as cellar_name,
             g.item_type, g.item_id, g.item_name, g.bottle_count,
             (count(*) over ())::int as total
      from grouped g
      join public.cellars c on c.id = g.cellar_id
      order by g.exact desc, g.prefix desc, g.sim desc,
               lower(g.item_name) asc, lower(c.name) asc,
               g.cellar_id asc, g.item_id asc
      limit ${limit}
    `);

    const hits = rows.map((row): BottleSearchHit => {
      if (row.item_type === null || !isItemType(row.item_type)) {
        throw new ConflictError(
          `a cellar_items row in ${row.cellar_id} names no item`,
        );
      }
      return {
        cellarItemId: row.cellar_item_id,
        cellarId: row.cellar_id,
        cellarName: row.cellar_name,
        item: { type: row.item_type, id: row.item_id },
        itemName: row.item_name,
        bottleCount: Number(row.bottle_count),
      };
    });
    return { hits, totalCount: Number(rows[0]?.total ?? 0) };
  }

  /**
   * Shared by the page and its `count(*)` — see `PageScope`. A `section`
   * narrows the visibility clause (D2); it never replaces it.
   */
  async #scope(
    ctx: Ctx,
    section: CollectionSection | null = null,
  ): Promise<PageScope> {
    return {
      from: sql`public.cellars c`,
      where: await sectionedVisibleWhere(this.db, ctx, CELLAR_ROW, section),
    };
  }

  async #read(
    ctx: Ctx,
    after: KeysetCursor | null,
    limit: number,
    section: CollectionSection | null,
  ): Promise<readonly CellarIdRow[]> {
    const viewer = ctx.viewerId;
    if (viewer === null) throw new ForbiddenError("sign in to see cellars");
    const { from, where } = await this.#scope(ctx, section);
    const { rows } = await this.db.execute<CellarIdRow>(sql`
      select s.id, s.sort_key from (
        select c.id, ${sortKeyOf(viewer)} as sort_key
        from ${from}
        ${ACTIVITY_JOIN}
        where ${where}
      ) s
      where ${keysetWhere(after, SORT_KEY, ID, "text", "desc")}
      order by ${keysetOrder(SORT_KEY, ID, "desc")}
      limit ${limit}
    `);
    return rows;
  }

  /**
   * `canSee` (`packages/policy`), branch for branch:
   *
   *   1. owner — creator **or** co-owner, regardless of privacy;
   *   2. `PUBLIC`;
   *   3. `FRIENDS` and the viewer is a friend of the creator;
   *   4. otherwise no.
   *
   * `bypassesPolicy` (§1.6: system **and** admin) drops the clause entirely,
   * which is what `canSee`'s own first line does. It can only ever apply to an
   * admin reading *their own* collection: `ViewerCollectionActorBase` refuses
   * any ctx whose viewer is not this actor's key, so there is no way to address
   * somebody else's `/cellars` with an admin token (C2's narrowing).
   */
  async #visibilityClause(ctx: Ctx) {
    return visibleWhere(this.db, ctx, CELLAR_ROW);
  }

  /**
   * qa2 PR 2, "All bottles": `CellarActor.itemGroups` over every cellar the
   * viewer created or co-owns (`stats`' set), with that method's own order,
   * grouping and search, so a list reads the same in one cellar and in all.
   * The same drink in two cellars is two groups.
   *
   * The whole list is arranged here and cut to the page: two statements, the
   * bottles and what the sort needs. A search reads its names and vectors per
   * item type instead, and embeds the phrase.
   */
  async itemGroups(
    ctx: Ctx,
    args: ViewerItemGroupsArgs,
  ): Promise<ViewerItemGroupPage> {
    const status = args.status ?? "ACTIVE";
    if (!Object.hasOwn(STATUS_WHERE, status)) {
      throw new ValidationError(`not a cellar item status: ${String(status)}`);
    }
    const narrowed = sql`${STATUS_WHERE[status]} and ${typesWhere(args.types)}`;
    const none: ViewerItemGroupPage = {
      ...emptyPage(),
      bottleCount: 0,
      meaning: "NOT_ASKED",
    };
    return await this.batch(ctx, null, none, async () => {
      const viewer = ctx.viewerId;
      if (viewer === null) return none;
      const where = sql`ci.cellar_id in (
          select c.id from public.cellars c where ${ownedBy(viewer)}
        ) and ${narrowed}`;
      const query = args.search?.trim() ?? "";
      const { ordered, meaning }: Arranged =
        query === ""
          ? {
              ordered: await this.#arranged(viewer, where, args.sort),
              meaning: "NOT_ASKED",
            }
          : await this.#searched(ctx, where, query, args.sort);

      const groups = groupInOrder(
        ordered,
        ({ dto }) =>
          `${dto.cellarId}:${dto.item.type}:${dto.item.id}:${dto.emptyAt === null}`,
      ).flatMap(({ lead, members }) =>
        toGroups(members, true).map((group) => ({
          cellarId: lead.dto.cellarId,
          group,
        })),
      );
      return {
        ...offsetPage(groups, args.page),
        bottleCount: ordered.length,
        meaning,
      };
    });
  }

  /** The bottles (`ci`) that `where` keeps, newest added first, as `CellarActor` loads. */
  async #bottlesWhere(where: SQL) {
    // Drizzle's own select, so the rows come typed and parsed.
    return await this.db
      .select()
      .from(BOTTLE)
      .where(where)
      .orderBy(desc(BOTTLE.createdAt), desc(BOTTLE.id));
  }

  async #arranged(
    viewer: string,
    where: SQL,
    sort: CellarItemSort | null | undefined,
  ) {
    const rows = await this.#bottlesWhere(where);
    const dtos = rows.map((row) => toItemDto(row, null));
    const keys = await this.#sortKeys(viewer, where, dtos, sort);
    const inOrder = (): CellarItemDto[] => {
      if (keys === null) return sorted(dtos, sort);
      if (sort === "ACTIVITY_DESC") {
        const at = (dto: CellarItemDto) => keys.latest.get(dto.id) ?? null;
        return dtos.sort((a, b) => instantDesc(at(a), at(b)));
      }
      const names = byName(keys.names);
      return sort === "NAME_ASC"
        ? dtos.sort(names)
        : dtos.sort(
            byKey(keys.keys, KEYED_SORTS[sort as KeyedSort].descending, names),
          );
    };
    return inOrder().map((dto) => ({ dto, match: null }));
  }

  /** What `sort` needs beyond the bottles themselves; `null` for nothing. */
  async #sortKeys(
    viewer: string,
    where: SQL,
    dtos: readonly CellarItemDto[],
    sort: CellarItemSort | null | undefined,
  ) {
    const names = new Map<string, string>();
    const keys = new Map<string, string | number>();
    const latest = new Map<string, string>();
    if (sort === "ACTIVITY_DESC") {
      const { rows } = await this.db.execute<{ id: string; at: string }>(sql`
        select ci.id, ${isoText(sql`max(k.created_at)`)} as at
        from public.cellar_items ci
        join public.check_ins k on k.cellar_item_id = ci.id
        where ${where}
        group by ci.id
      `);
      for (const row of rows) latest.set(row.id, row.at);
      return { names, keys, latest };
    }
    const keyed =
      sort != null && Object.hasOwn(KEYED_SORTS, sort)
        ? KEYED_SORTS[sort as KeyedSort].key
        : null;
    if (keyed === null && sort !== "NAME_ASC") return null;

    const held = new Map<ItemType, Set<string>>();
    for (const { item } of dtos) {
      held.set(item.type, (held.get(item.type) ?? new Set()).add(item.id));
    }
    if (held.size === 0) return { names, keys, latest };
    // Each kind by its own ids, so every table is read by its index.
    const items = sql.join(
      [...held].map(([type, idSet]) => {
        const ids = uuidArray([...idSet], "item id");
        const brandOf = ARCS.itemBrands.column(type, "ib");
        const key =
          keyed === "maker"
            ? sql`m.name`
            : keyed === "style"
              ? sql`t.${sql.identifier(STYLE_COLUMN[type])}::text`
              : sql`null::text`;
        const maker =
          keyed === "maker"
            ? sql`left join (
                select distinct on (${brandOf}) ${brandOf} as item_id, b.name
                from public.item_brands ib
                join public.brands b on b.id = ib.brand_id
                where ${brandOf} = any(${ids})
                order by ${brandOf}, ib.is_primary desc nulls last,
                         ib.created_at, b.name
              ) m on m.item_id = t.id`
            : sql``;
        return sql`select ${sql.param(type)}::text as type, t.id, t.name, ${key} as key
          from ${ITEM_TABLES[type]} t ${maker} where t.id = any(${ids})`;
      }),
      sql` union all `,
    );
    const { rows } = await this.db.execute<{
      id: string;
      name: string | null;
      key: string | number | null;
    }>(
      keyed === "rating"
        ? sql`select i.id, i.name, my.score as key from (${items}) i
              left join ${myRatings(viewer)} my
                on my.item_id = i.id and my.item_type = i.type`
        : items,
    );
    for (const row of rows) {
      if (row.name !== null) names.set(row.id, row.name);
      if (row.key !== null) keys.set(row.id, row.key);
    }
    return { names, keys, latest };
  }

  /** `CellarActor.itemGroups`' search: it narrows, and orders by likeness. */
  async #searched(
    ctx: Ctx,
    where: SQL,
    query: string,
    sort: CellarItemSort | null | undefined,
  ): Promise<Arranged> {
    const rows = await this.#bottlesWhere(where);
    if (rows.length === 0) return { ordered: [], meaning: "USED" };
    const candidates = candidatesOf(rows, query);
    const refs = [
      ...new Map(
        rows.map((row) => {
          const ref = ARCS.cellarItems.requireRefOf(row);
          return [ref.id, ref] as const;
        }),
      ).values(),
    ];
    const [scores, distances] = await Promise.all([
      nameScores(this.db, refs, query),
      this.#embed(ctx, query).then(
        (vector) => vectorDistances(this.db, refs, vector),
        // No model costs the meaning arm, not the search.
        () => null,
      ),
    ]);
    const ordered = narrowCandidates(candidates, scores, distances, {
      nameThreshold: CELLAR_NAME_THRESHOLD,
      closeNameThreshold: CELLAR_CLOSE_NAME_THRESHOLD,
    }).map((hit) => ({
      dto: toItemDto(hit.value, hit.distance),
      match: hit.match,
    }));
    if (sort === "FINISHED_DESC") {
      ordered.sort((a, b) => finishedDesc(a.dto, b.dto));
    }
    const meaning: CellarSearchMeaning =
      distances === null ? "UNAVAILABLE" : "USED";
    return { ordered, meaning };
  }

  /**
   * qa2 PR 2, Drink tonight: the rule is `pickTonight`
   * (`packages/contracts/src/drink-tonight.ts`); this finds its bottles, the
   * viewer's own cellars' unfinished ones, and leaves out what they put away
   * for the day. `cellarId` narrows to their cellars at that cellar's place,
   * or to it alone when it has none (R7).
   *
   * Two statements: what the rule reads of every bottle, then the picked rows
   * whole. A cellar they may see but not pour from picks nothing; one they may
   * not see answers as absent.
   */
  async drinkTonight(
    ctx: Ctx,
    args: DrinkTonightArgs,
  ): Promise<DrinkTonightDto> {
    const first = args.first ?? DRINK_TONIGHT_MAX;
    if (!Number.isInteger(first) || first < 1 || first > DRINK_TONIGHT_MAX) {
      throw new ValidationError(
        `first must be an integer in [1, ${DRINK_TONIGHT_MAX}], got ${first}`,
      );
    }
    const cellarId =
      args.cellarId == null ? null : requireUuid(args.cellarId, "cellarId");
    const none: DrinkTonightDto = { picks: [], skipped: 0 };
    return await this.batch(ctx, null, none, async () => {
      const viewer = ctx.viewerId;
      if (viewer === null) return none;
      const now = new Date();
      const rows = await this.#tonightRows(viewer, cellarId, now);
      const skipped = Number(rows[0]?.skipped ?? 0);
      if (cellarId !== null && rows[0]?.asked !== true) {
        await this.#requireCellarVisible(ctx, cellarId);
        return { picks: [], skipped };
      }

      const refOf = (row: TonightRow): ItemRef => {
        if (!isItemType(row.item_type)) {
          throw new ConflictError(`bottle ${String(row.id)} names no item`);
        }
        return { type: row.item_type, id: row.item_id };
      };
      const bottles = rows.flatMap((row): TonightBottle[] =>
        row.id === null
          ? []
          : [
              {
                id: row.id,
                cellarId: row.cellar_id,
                item: refOf(row),
                itemName: row.item_name,
                style: { style: row.style },
                vintageYear: row.vintage_year,
                isOpen: row.is_open,
                openAt: row.open_at,
                packagedOn: row.packaged_on,
                acquiredOn: row.acquired_on,
                drinkFrom: row.drink_from,
                drinkUntil: row.drink_until,
                createdAt: row.created_at,
                rating: row.score,
              },
            ],
      );
      const choices = pickTonight({
        bottles,
        skipped: rows.filter((row) => row.is_skipped).map(refOf),
        now,
        timeZone: args.timeZone,
        first,
      });
      if (choices.length === 0) return { picks: [], skipped };
      const whole = await this.db
        .select()
        .from(cellarItems)
        .where(
          inArray(
            cellarItems.id,
            choices.map((choice) => choice.bottleId),
          ),
        );
      const byId = new Map(
        whole.map((row) => [row.id, cellarItemDtoFrom(row)]),
      );
      return {
        skipped,
        picks: choices.flatMap(({ bottleId, ...choice }) => {
          const bottle = byId.get(bottleId);
          // Gone, moved, finished or poured out between the two reads.
          return bottle === undefined ||
            bottle.cellarId !== choice.cellarId ||
            bottle.emptyAt !== null ||
            bottle.percentageRemaining <= 0
            ? []
            : [{ ...choice, bottle }];
        }),
      };
    });
  }

  /**
   * One row a bottle, each with the two answers that hold for the whole read:
   * how many drinks are put away, and whether `cellarId` is one of theirs.
   * With no bottle there is one row, its `id` null.
   */
  async #tonightRows(
    viewer: string,
    cellarId: string | null,
    now: Date,
  ): Promise<readonly TonightRow[]> {
    const arc = ARCS.cellarItems;
    const table = (type: ItemType) =>
      sql.identifier(`it_${type.toLowerCase()}`);
    const ofTable = (of: (type: (typeof TONIGHT_TYPES)[number]) => SQL) =>
      sql`coalesce(${sql.join(TONIGHT_TYPES.map(of), sql`, `)})`;
    const { rows } = await this.db.execute<TonightRow>(sql`
      with mine as (
        select c.id, c.place_id from public.cellars c where ${ownedBy(viewer)}
      ),
      asked as (
        select id, place_id from mine where id = ${cellarId}::uuid
      ),
      put_away as (
        select item_type::text as item_type, item_id
        from public.drink_tonight_skips
        where user_id = ${viewer}::uuid
          and until > ${now.toISOString()}::timestamptz
      ),
      bottle as (
        select ci.id, ci.cellar_id,
               ${arc.typeExpr("ci")}::text as item_type,
               ${arc.idExpr("ci")} as item_id,
               ${ofTable((type) => sql`${table(type)}.name`)} as item_name,
               ${ofTable(
                 (type) =>
                   sql`${table(type)}.${sql.identifier(SHELF_STYLE[type])}::text`,
               )} as style,
               coalesce(extract(year from ${table("WINE")}.vintage)::int,
                        ${table("SAKE")}.vintage::int) as vintage_year,
               (ci.open_at is not null or ci.percentage_remaining < 100)
                 as is_open,
               ${isoText(sql`ci.open_at`)} as open_at,
               ci.packaged_on::text, ci.acquired_on::text,
               ci.drink_from::text, ci.drink_until::text,
               ${isoText(sql`ci.created_at`)} as created_at
        from public.cellar_items ci
        join mine on mine.id = ci.cellar_id
        ${sql.join(
          TONIGHT_TYPES.map(
            (type) => sql`left join ${ITEM_TABLES[type]} ${table(type)}
              on ${table(type)}.id = ${arc.column(type, "ci")}`,
          ),
          sql` `,
        )}
        where ci.empty_at is null
          -- Poured to the last, and not yet said to be finished.
          and ci.percentage_remaining > 0
          and ${typesWhere(TONIGHT_TYPES)}
          and (${cellarId}::uuid is null
               or mine.id = (select id from asked)
               or mine.place_id = (select place_id from asked))
      )
      select (select count(*) from put_away)::int as skipped,
             exists (select 1 from asked) as asked,
             (away.item_id is not null) as is_skipped,
             my.score, bottle.*
      from (select 1) one
      left join bottle on true
      left join ${myRatings(viewer)} my
        on my.item_id = bottle.item_id and my.item_type = bottle.item_type
      left join put_away away
        on away.item_id = bottle.item_id and away.item_type = bottle.item_type
    `);
    return rows;
  }

  /** Not theirs: seen (a friend's) or not, as `CellarActor` itself answers. */
  async #requireCellarVisible(ctx: Ctx, cellarId: string): Promise<void> {
    const { rows } = await this.db.execute<{ one: number }>(sql`
      select 1 as one from public.cellars c
      where c.id = ${cellarId}::uuid and ${await this.#visibilityClause(ctx)}
    `);
    if (rows.length === 0) throw absentRow("CellarActor", cellarId);
  }
}
