/**
 * `DraftsCollectionActor(viewerId)` — SV-B (L6, L30). The contract and its
 * reasoning are in `packages/contracts/src/drafts.ts`.
 *
 * Reads only, fresh per call, like every collection actor: `item_onboardings`
 * is `ItemOnboardingActor`'s to write, and nothing here is cached. Every query
 * is pinned to `user_id = viewer` (and, for items, `created_by_id = viewer`),
 * and the key check in `ViewerCollectionActorBase` runs before any of them,
 * so no argument can widen what a viewer reads past their own rows.
 */
import type {
  ActorCategory,
  Ctx,
  DraftNeed,
  DraftsCollectionActorInterface,
  ItemOnboardingDto,
  ItemRef,
  ItemType,
  NeedsDetailsArgs,
  ToFinishArgs,
  ToFinishMenuMatchDto,
  ToFinishRowDto,
  ToFinishSummaryDto,
} from "@cellar-assistant/contracts";
import {
  CATALOG_CANDIDATES_KEY,
  DRAFT_NEEDS,
  DraftsCollectionActorDescriptor,
  DUPLICATE_CHECKED_KEY,
  DUPLICATE_SURE,
  draftNeedOf,
  FIELD_CONFIDENCE_KEY,
  FIELD_CONFIDENCES,
  fieldsOf,
  ITEM_TYPES,
  isItemType,
  NON_VINTAGE,
  requireReverseEdgeBatch,
  sanitiseFieldConfidence,
  storedCandidatesOf,
  toFinishReasonOf,
  ValidationError,
} from "@cellar-assistant/contracts";
import { itemOnboardings } from "@cellar-assistant/db";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  or,
  type SQL,
  sql,
} from "@cellar-assistant/db/orm";
import {
  type LookAlikeRow,
  normalisedName,
  sameVintage,
  VINTAGE_READ_KEY,
  vintageOf,
} from "../lib/catalog-look-alikes.ts";
import { cellarOwnedBySql } from "../lib/cellar-ownership.ts";
import { ViewerCollectionActorBase } from "../lib/collection-actor-base.ts";
import { requireUuidValue } from "../lib/collection-sql.ts";
import type { DbOrTx } from "../lib/db.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { ITEM_TABLES } from "../lib/item-bindings.ts";
import { placeRefVisibleToSql } from "../lib/unshared-places.ts";
import { onboardingRowToDto } from "./item-onboarding-actor.ts";

/**
 * The fields a label read guessed: those it gave a confidence for
 * (`defaults.fieldConfidence`, "for each field you filled in"), sorted —
 * `jsonb` keeps no key order to preserve.
 */
export const guessedFieldsOf = (defaults: unknown): string[] =>
  typeof defaults === "object" && defaults !== null && !Array.isArray(defaults)
    ? Object.keys(
        sanitiseFieldConfidence(
          (defaults as Record<string, unknown>)[FIELD_CONFIDENCE_KEY],
        ),
      ).sort()
    : [];

/**
 * MC-tofinish: every `NEEDS_DETAILS` row of the viewer's (L25), each
 * `COMPLETED` one whose read matched several items (MC-whichone) or one
 * the duplicate check is sure of (FR-3, "Is this it?"), and each
 * `FAILED` one with a front-label photo that no later row of theirs
 * re-used (L26) — a retry of the same shot supersedes the failure, and so
 * does any row of that shot whose bottle is in (R-305).
 */
const toFinishWhere = (
  viewer: string,
  wantedCellar: string | null | undefined,
): SQL | undefined => {
  const cellarId =
    wantedCellar === undefined || wantedCellar === null
      ? null
      : requireUuidValue(String(wantedCellar), "cellarId").toLowerCase();
  return and(
    eq(itemOnboardings.userId, viewer),
    or(
      eq(itemOnboardings.status, "NEEDS_DETAILS"),
      // MC-whichone (H-44): a read left at "Which one?" blocks landing
      // without a Finish later; `isWhichOne` is the same test in TS.
      and(
        eq(itemOnboardings.status, "COMPLETED"),
        sql`jsonb_typeof(${itemOnboardings.defaults} -> ${CATALOG_CANDIDATES_KEY}) = 'array'`,
        sql`jsonb_array_length(${itemOnboardings.defaults} -> ${CATALOG_CANDIDATES_KEY}) >= 2`,
      ),
      // FR-3 (F-1): so is one left at "Is this it?": the duplicate check
      // ran on this read and is sure of its one candidate (`isSureMatch`).
      and(
        eq(itemOnboardings.status, "COMPLETED"),
        sql`(${itemOnboardings.defaults} -> ${DUPLICATE_CHECKED_KEY}) = 'true'::jsonb`,
        sql`jsonb_typeof(${itemOnboardings.defaults} -> ${CATALOG_CANDIDATES_KEY}) = 'array'`,
        sql`jsonb_array_length(${itemOnboardings.defaults} -> ${CATALOG_CANDIDATES_KEY}) = 1`,
        sql`case
          when jsonb_typeof(${itemOnboardings.defaults} -> ${CATALOG_CANDIDATES_KEY} -> 0 -> 'confidence') = 'number'
          then (${itemOnboardings.defaults} -> ${CATALOG_CANDIDATES_KEY} -> 0 ->> 'confidence')::float8 >= ${DUPLICATE_SURE}
          else false
        end`,
      ),
      and(
        eq(itemOnboardings.status, "FAILED"),
        isNotNull(itemOnboardings.frontLabelImageId),
        sql`not exists (
          select 1 from public.item_onboardings later
          where later.user_id = ${itemOnboardings.userId}
            and later.front_label_image_id = ${itemOnboardings.frontLabelImageId}
            and later.id <> ${itemOnboardings.id}
            and (
              (later.created_at, later.id) > (${itemOnboardings.createdAt}, ${itemOnboardings.id})
              or later.status in ('CONFIRMED', 'MATCHED', 'NEEDS_DETAILS')
            )
        )`,
      ),
    ),
    cellarId === null ? undefined : eq(itemOnboardings.cellarId, cellarId),
  );
};

/** A To finish row with what it still needs, `null` when it is ready. */
export type ToFinishDraft = ToFinishRowDto & {
  readonly need: DraftNeed | null;
};

/**
 * `viewer`'s To finish rows, newest first, each with what it still needs: what
 * the list shows, the summary counts and `CONFIRM_DRAFTS` takes.
 *
 * A draft can outlive its owner's right to its cellar (a co-owner removed
 * since), and its bottles could not go in there, so it needs a cellar.
 */
export const toFinishDrafts = async (
  db: DbOrTx,
  viewer: string,
  cellarId?: string | null,
): Promise<readonly ToFinishDraft[]> => {
  const rows = await db
    .select()
    .from(itemOnboardings)
    .where(toFinishWhere(viewer, cellarId))
    // No limit (F-73): the API pages over this list and the count counts
    // every row, so a bound here left the oldest drafts unreachable. A
    // draft is written one Finish later at a time, by its owner alone.
    .orderBy(desc(itemOnboardings.updatedAt), desc(itemOnboardings.id));
  const drafts = rows.flatMap((row) => {
    const dto = onboardingRowToDto(row);
    // The where clause already applied L26 to every FAILED row it kept.
    const reason = toFinishReasonOf(dto, true);
    return reason === null ? [] : [{ ...dto, reason, need: draftNeedOf(dto) }];
  });
  const aimedAt = new Set(
    drafts.flatMap(({ need, cellarId: id }) =>
      need === null && id !== null ? [id] : [],
    ),
  );
  if (aimedAt.size === 0) return drafts;
  const { rows: theirs } = await db.execute<{ readonly id: string }>(sql`
    select c.id from public.cellars c
    where c.id in (${sql.join(
      [...aimedAt].map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
      and ${cellarOwnedBySql(viewer, "c")}
  `);
  const open = new Set(theirs.map(({ id }) => id));
  return drafts.map((draft) =>
    draft.need === null && draft.cellarId !== null && !open.has(draft.cellarId)
      ? { ...draft, need: "NO_CELLAR" as const }
      : draft,
  );
};

/** A drink as the match compares it: a catalog row, or one a draft will make. */
type Namesake = Pick<
  LookAlikeRow,
  "item_type" | "item_id" | "name" | "vintage" | "brand"
>;

type MatchedDraft = Pick<
  ItemOnboardingDto,
  "id" | "itemType" | "draftFields" | "vintageAnswer" | "defaults"
>;

/** A maker as compared, folded as names are; none is "". */
const makerOf = (brand: string | null | undefined): string =>
  normalisedName(brand ?? "");

/** What a draft is matched by: its kind, name, maker and year. */
const drinkOf = (draft: MatchedDraft) => {
  const {
    name = "",
    brandName,
    attributes,
  } = fieldsOf(
    draft.draftFields === null ? null : JSON.parse(draft.draftFields),
  );
  const type = draft.itemType;
  const key = VINTAGE_READ_KEY[type];
  const vintage =
    key === null
      ? undefined
      : type === "WINE" && draft.vintageAnswer === "NON_VINTAGE"
        ? NON_VINTAGE
        : vintageOf(attributes?.[key]);
  // "None of these" and a lookup that found nothing are both stored as `[]`,
  // so either is taken as the answer: a double is mild, the wrong drink isn't.
  const noneOfThese = storedCandidatesOf(draft.defaults)?.length === 0;
  return { id: draft.id, type, name, brandName, key, vintage, noneOfThese };
};
type Drink = ReturnType<typeof drinkOf>;

const namesakeKey = (type: string, name: string): string =>
  `${type}\0${normalisedName(name)}`;

/**
 * The one drink a draft already is (D9, LB20): of its kind, with its name, year
 * and maker, both named alike or both unnamed; names compare with case, spacing
 * and accents aside. Two such are no answer. After "None of these" only a drink
 * `made` in the same batch counts, never one the catalog had before.
 *
 * Unlike a sheet's blank year (`verdictOf`), a wine draft's "No vintage" is an
 * answer, so it finds the wine with no year.
 */
const sameDrink = (
  { type, brandName, key, vintage, noneOfThese }: Drink,
  namesakes: readonly Namesake[],
  made: ReadonlySet<string>,
): Namesake | null => {
  const agrees = (row: Namesake): boolean =>
    key === null || sameVintage(type, { [key]: vintage }, row.vintage);
  const kept = namesakes.filter(
    (row) =>
      makerOf(row.brand) === makerOf(brandName) &&
      (!noneOfThese || made.has(row.item_id)) &&
      (vintage === undefined || agrees(row)),
  );
  const [only] = kept;
  return kept.length === 1 && only !== undefined && agrees(only) ? only : null;
};

/** The catalog's drinks with these names, by {@link namesakeKey}: one query. */
const namesakesOf = async (
  db: DbOrTx,
  drinks: readonly Drink[],
): Promise<Map<string, Namesake[]>> => {
  const out = new Map<string, Namesake[]>();
  const types = ITEM_TYPES.filter((type) =>
    drinks.some((d) => d.type === type),
  );
  if (types.length === 0) return out;
  const arms = types.map((type) => {
    const names = new Set(
      drinks.filter((d) => d.type === type).map((d) => d.name.trim()),
    );
    return sql`
      select ${type}::text as item_type, t.id::text as item_id, t.name,
             ${VINTAGE_READ_KEY[type] === null ? sql`null::text` : sql`t.vintage::text`} as vintage,
             (select b.name from public.item_brands ib
              join public.brands b on b.id = ib.brand_id
              where ${ARCS.itemBrands.column(type, "ib")} = t.id
              order by ib.is_primary desc, b.name asc limit 1) as brand
      from ${ITEM_TABLES[type]} t
      where t.id in (
        select same.id
        from jsonb_array_elements_text(${JSON.stringify([...names])}::jsonb) as wanted(name)
        join ${ITEM_TABLES[type]} same
          on public.fold_accents(wanted.name) <<% public.fold_accents(same.name)
         and similarity(public.fold_accents(wanted.name), public.fold_accents(same.name)) = 1
      )`;
  });
  const rows = await db.transaction(async (tx) => {
    // For this transaction only. Equal names score 1.
    await tx.execute(sql`
      select set_config('pg_trgm.strict_word_similarity_threshold', '0.9', true)
    `);
    return (await tx.execute<Namesake>(sql.join(arms, sql` union all `))).rows;
  });
  for (const row of rows) {
    const key = namesakeKey(row.item_type, row.name);
    out.set(key, [...(out.get(key) ?? []), row]);
  }
  return out;
};

/**
 * The catalog drink each draft already is, by draft id; one the catalog lacks
 * is left out. `CONFIRM_DRAFTS` asks it before each drink it makes, with the
 * ids of the drinks it `made` so far, so the second draft of a new drink finds
 * the first's, as {@link newDrinksIn} counts.
 */
export const catalogDrinksOf = async (
  db: DbOrTx,
  drafts: readonly MatchedDraft[],
  made: Iterable<string> = [],
): Promise<ReadonlyMap<string, ItemRef>> => {
  const drinks = drafts.map(drinkOf);
  const madeIds = new Set([...made].map((id) => id.toLowerCase()));
  const namesakes = await namesakesOf(db, drinks);
  return new Map(
    drinks.flatMap((drink) => {
      const found = sameDrink(
        drink,
        namesakes.get(namesakeKey(drink.type, drink.name)) ?? [],
        madeIds,
      );
      return found === null
        ? []
        : [[drink.id, { type: drink.type, id: found.item_id }] as const];
    }),
  );
};

/** How many drinks these ready drafts add to the catalog, added in turn. */
const newDrinksIn = async (
  db: DbOrTx,
  drafts: readonly MatchedDraft[],
): Promise<number> => {
  const drinks = drafts.map(drinkOf);
  const namesakes = await namesakesOf(db, drinks);
  // A draft counted stands for the drink it makes, by its own id.
  const made = new Set<string>();
  for (const drink of drinks) {
    const key = namesakeKey(drink.type, drink.name);
    const known = namesakes.get(key) ?? [];
    if (sameDrink(drink, known, made) !== null) continue;
    made.add(drink.id);
    namesakes.set(key, [
      ...known,
      {
        item_type: drink.type,
        item_id: drink.id,
        name: drink.name,
        vintage: drink.vintage ?? null,
        brand: drink.brandName ?? null,
      },
    ]);
  }
  return made.size;
};

export class DraftsCollectionActor
  extends ViewerCollectionActorBase<null>
  implements DraftsCollectionActorInterface
{
  static readonly category: ActorCategory =
    DraftsCollectionActorDescriptor.category;

  async toFinish(
    ctx: Ctx,
    args: ToFinishArgs,
  ): Promise<readonly ToFinishRowDto[]> {
    const { needs, ready } = args;
    return await this.batch(ctx, null, [], async () => {
      const rows = await toFinishDrafts(
        this.db,
        ctx.viewerId ?? this.key,
        args.cellarId,
      );
      return rows.filter(
        ({ need }) =>
          (needs == null || (need !== null && needs.includes(need))) &&
          (ready == null || ready === (need === null)),
      );
    });
  }

  async toFinishCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number> {
    return await this.batch(ctx, null, 0, async () => {
      const drafts = await this.#draftCount(ctx, args);
      // L73: a scan is aimed at no cellar, so one cellar's count is drafts.
      if (args.cellarId !== undefined && args.cellarId !== null) return drafts;
      const { rows: scans } = await this.db.execute<{ n: number }>(sql`
        select count(distinct sc.id)::int as n
        from ${this.#menuMatchesFrom()}
        where ${this.#menuMatchesWhere(ctx)}
      `);
      return drafts + (scans[0]?.n ?? 0);
    });
  }

  async toFinishMenuMatches(
    ctx: Ctx,
  ): Promise<readonly ToFinishMenuMatchDto[]> {
    return await this.batch(ctx, null, [], async () => {
      const viewer = ctx.viewerId ?? this.key;
      const placeId = sql`coalesce(sc.manual_place_override, sc.place_id, sc.estimated_place_id)`;
      const { rows } = await this.db.execute<{
        readonly menu_scan_id: string;
        readonly place_id: string | null;
        readonly place_name: string | null;
        readonly n: number;
        readonly latest_at: string | Date;
      }>(sql`
        select sc.id as menu_scan_id, p.id as place_id, p.name as place_name,
               count(*)::int as n, max(s.created_at) as latest_at
        from ${this.#menuMatchesFrom()}
        left join public.places p
          on p.id = ${placeId}
         and ${placeRefVisibleToSql(viewer, sql`p.id`)}
        where ${this.#menuMatchesWhere(ctx)}
        group by sc.id, p.id, p.name
        order by max(s.created_at) desc, sc.id desc
      `);
      return rows.map((row) => ({
        menuScanId: row.menu_scan_id,
        placeId: row.place_id,
        placeName: row.place_name,
        count: row.n,
        latestAt: new Date(row.latest_at).toISOString(),
      }));
    });
  }

  /** L27: the old name answers To finish semantics — same rows. */
  async needsDetails(
    ctx: Ctx,
    args: NeedsDetailsArgs,
  ): Promise<readonly ItemOnboardingDto[]> {
    return await this.toFinish(ctx, args);
  }

  /** L27: the old name answers To finish semantics — same count. */
  /**
   * Deprecated (L27): how many rows `needsDetails` lists — drafts only, so
   * it keeps agreeing with its own list now `toFinishCount` counts menu
   * matches too (L73).
   */
  async needsDetailsCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number> {
    return await this.batch(ctx, null, 0, () => this.#draftCount(ctx, args));
  }

  async #draftCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number> {
    const rows = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(itemOnboardings)
      .where(toFinishWhere(ctx.viewerId ?? this.key, args.cellarId));
    return rows[0]?.n ?? 0;
  }

  async unconfirmedFields(
    ctx: Ctx,
    items: readonly ItemRef[],
  ): Promise<readonly (readonly string[])[]> {
    requireReverseEdgeBatch(items, "unconfirmedFields items");
    const refs = items.map((item) => {
      if (!isItemType(item.type)) {
        throw new ValidationError(`"${item.type}" is not an item type`);
      }
      return {
        type: item.type,
        id: requireUuidValue(String(item.id), "item id").toLowerCase(),
      };
    });
    return await this.batch(
      ctx,
      null,
      refs.map(() => []),
      async () => {
        const viewer = this.key;
        // item key -> the onboarding that created it, the viewer's items only.
        const onboardingOf = new Map<string, string>();
        const byType = new Map<ItemType, string[]>();
        for (const ref of refs) {
          byType.set(ref.type, [...(byType.get(ref.type) ?? []), ref.id]);
        }
        for (const [type, ids] of byType) {
          const table = ITEM_TABLES[type];
          const rows = await this.db
            .select({ id: table.id, onboardingId: table.itemOnboardingId })
            .from(table)
            .where(and(inArray(table.id, ids), eq(table.createdById, viewer)));
          for (const row of rows) {
            if (row.onboardingId !== null) {
              onboardingOf.set(`${type}:${row.id}`, row.onboardingId);
            }
          }
        }
        const onboardingIds = [...new Set(onboardingOf.values())];
        const fieldsOf = new Map<string, string[]>();
        if (onboardingIds.length > 0) {
          const rows = await this.db
            .select({
              id: itemOnboardings.id,
              defaults: itemOnboardings.defaults,
              confirmedFields: itemOnboardings.confirmedFields,
            })
            .from(itemOnboardings)
            .where(
              and(
                inArray(itemOnboardings.id, onboardingIds),
                eq(itemOnboardings.userId, viewer),
              ),
            );
          for (const row of rows) {
            const confirmed = new Set(row.confirmedFields);
            fieldsOf.set(
              row.id,
              guessedFieldsOf(row.defaults).filter(
                (field) => !confirmed.has(field),
              ),
            );
          }
        }
        return refs.map((ref) => {
          const onboardingId = onboardingOf.get(`${ref.type}:${ref.id}`);
          return onboardingId === undefined
            ? []
            : (fieldsOf.get(onboardingId) ?? []);
        });
      },
    );
  }

  async unconfirmedBottleCount(ctx: Ctx): Promise<number> {
    return await this.batch(ctx, null, 0, async () => {
      const viewer = this.key;
      // One join per item table (`ARCS`): a bottle names exactly one item.
      // The guessed-fields test is `guessedFieldsOf` in SQL — a key of
      // `defaults.fieldConfidence` with a known level — less `confirmed_fields`.
      const alias = (type: ItemType) => `it_${type.toLowerCase()}`;
      const joins = sql.join(
        ITEM_TYPES.map(
          (type) =>
            sql`left join ${ITEM_TABLES[type]} ${sql.identifier(alias(type))}
                on ${sql.identifier(alias(type))}.id = ${ARCS.cellarItems.column(type, "ci")}`,
        ),
        sql` `,
      );
      const coalesced = (column: string) =>
        sql`coalesce(${sql.join(
          ITEM_TYPES.map(
            (type) =>
              sql`${sql.identifier(alias(type))}.${sql.identifier(column)}`,
          ),
          sql`, `,
        )})`;
      const { rows } = await this.db.execute<{ n: number }>(sql`
        select count(*)::int as n
        from public.cellar_items ci
        join public.cellars c on c.id = ci.cellar_id
        ${joins}
        join public.item_onboardings o
          on o.id = ${coalesced("item_onboarding_id")}
        where ${cellarOwnedBySql(viewer, "c")}
          and ci.empty_at is null
          and o.user_id = ${viewer}::uuid
          and ${coalesced("created_by_id")} = ${viewer}::uuid
          and jsonb_typeof(o.defaults -> ${FIELD_CONFIDENCE_KEY}) = 'object'
          and exists (
            select 1
            from jsonb_each(o.defaults -> ${FIELD_CONFIDENCE_KEY}) as g(field, level)
            where jsonb_typeof(g.level) = 'string'
              and (g.level #>> '{}') in (${sql.join(
                FIELD_CONFIDENCES.map((level) => sql`${level}`),
                sql`, `,
              )})
              and not (g.field = any(o.confirmed_fields))
          )
      `);
      return rows[0]?.n ?? 0;
    });
  }

  /**
   * L73: pending suggestions (§2.2: neither accepted nor rejected) on the
   * viewer's own scans — `MatchSuggestionsCollectionActor`'s scope, whose
   * `sc.user_id` clause is the whole authorization.
   */
  #menuMatchesFrom(): SQL {
    return sql`public.item_match_suggestions s
      join public.place_menu_items i on i.id = s.place_menu_item_id
      join public.menu_scans sc on sc.id = i.menu_scan_id`;
  }

  #menuMatchesWhere(ctx: Ctx): SQL {
    const viewer = ctx.viewerId ?? this.key;
    return sql`sc.user_id = ${viewer}::uuid
      and s.accepted is null
      and s.rejected is null`;
  }

  async toFinishSummary(ctx: Ctx): Promise<ToFinishSummaryDto> {
    const nothing: ToFinishSummaryDto = {
      total: 0,
      readyDrinks: 0,
      readyBottles: 0,
      newDrinks: 0,
      cellars: [],
      needs: [],
    };
    return await this.batch(ctx, null, nothing, async () => {
      const drafts = await toFinishDrafts(this.db, ctx.viewerId ?? this.key);
      const ready = drafts.filter(({ need }) => need === null);
      const bottlesIn = new Map<string, number>();
      for (const { cellarId, quantity } of ready) {
        if (cellarId === null) continue;
        bottlesIn.set(cellarId, (bottlesIn.get(cellarId) ?? 0) + quantity);
      }
      const cellars = [...bottlesIn]
        .map(([cellarId, bottles]) => ({ cellarId, bottles }))
        .sort(
          (a, b) =>
            b.bottles - a.bottles || a.cellarId.localeCompare(b.cellarId),
        );
      return {
        total: drafts.length,
        readyDrinks: ready.length,
        readyBottles: cellars.reduce((sum, { bottles }) => sum + bottles, 0),
        newDrinks: await newDrinksIn(this.db, ready),
        cellars,
        needs: DRAFT_NEEDS.map((need) => ({
          need,
          count: drafts.filter((draft) => draft.need === need).length,
        })).filter(({ count }) => count > 0),
      };
    });
  }
}
