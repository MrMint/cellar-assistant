/**
 * `CellarActor` — B1 (migration plan §2.1, §3).
 *
 * Owns `cellars`, `cellar_owners` and `cellar_items`, and loads all three on
 * activate: §2.1's "the cellar row, owners, all `cellar_items` (a cellar is
 * small enough to hold)". That sentence is load-bearing rather than
 * descriptive — because the whole aggregate is in memory, `items` sorts and
 * pages the cached list with `offsetPage` instead of issuing a keyset query
 * per call, and `semanticQuery` becomes a *re-sort* of that same list rather
 * than a different query.
 *
 * **`check_ins` left this aggregate in X02.** A log entry is about an item,
 * and a bottle is only where it was poured from, so its writer is
 * `CheckInActor`. This actor still answers the cellar-scoped history
 * (`checkIns`, `checkInsOf`) — read fresh per call, never cached, because it
 * no longer writes the rows (§1.3: cache only what you write) — and
 * `removeItem` no longer deletes a bottle's logs: the foreign key nulls their
 * `cellar_item_id`, and the drinker's history survives the bottle (D5).
 *
 * ## The four-branch rule, and where it does and does not apply
 *
 * `get`, `items` and `checkIns` all call `canSeeCellar`
 * (`@cellar-assistant/policy`): owner (creator or co-owner), or PUBLIC, or
 * FRIENDS-and-a-friend-of-the-creator, else hidden. `requireAggregate()` runs
 * first, so a viewer who may not see the cellar and a cellar that does not
 * exist are both `NotFoundError` and indistinguishable.
 *
 * Writes are not one rule but two:
 *
 * - **creator or co-owner** may rename, re-privacy, and add/change/remove
 *   items;
 * - **the creator alone** may change the co-owner set, or delete the cellar.
 *   `cellar_owners`' insert permission today is `cellar.created_by_id = me`,
 *   so a co-owner has never been able to recruit further co-owners, and that
 *   is worth keeping: it is the difference between sharing a cellar and
 *   giving away control of who can see it.
 *
 * ## §1.6's open decision, resolved: `checkIns` is gated on the *cellar*
 *
 * §1.6 records §2.1 and §2.2 disagreeing about check-in visibility, and asks
 * B1 to settle it. They are two different surfaces and they want two
 * different rules:
 *
 * - **This method is cellar-scoped.** It is reached by naming a cellar id and
 *   it answers "what has happened in this cellar". Serving it to a viewer who
 *   cannot see the cellar makes the cellar id an oracle: page the check-ins
 *   and you learn that a PRIVATE cellar exists, that it is active, and a set
 *   of `cellarItemId`s belonging to it. A private collection whose contents
 *   are enumerable through a side door is not private. So `checkIns` is
 *   `canSeeCellar`, exactly as §2.1 says — and the same rule as `get` and
 *   `items`, which is the only way the four-branch rule stays checkable.
 * - **§2.2's `CheckInsCollectionActor` is item-scoped** (C3). It is reached
 *   by naming an *item*, never a cellar; its answer names the drinker and
 *   never the cellar. `canSeeCheckIn`'s author-or-friend-of-author branch
 *   belongs there, and A4's reading of it stands untouched.
 *
 * So the product behaviour §1.6 worried about — "a friend can see that you
 * drank something without seeing the private cellar it came from" — survives
 * on the item page, where it was always meant to live, and is refused on the
 * cellar page, where it leaks. `canSeeCheckIn` is not wrong; it was attached
 * to the wrong method.
 *
 * One consequence worth naming: inside a cellar you *can* see, you see every
 * check-in, including a co-owner's, whether or not you are their friend —
 * a rule gated on friendship alone would hide co-owners' check-ins from each
 * other. The cellar is the unit of sharing; that is the point of co-ownership.
 *
 * ## Idempotency (§8.4)
 *
 * `cellar_items` has no natural unique constraint — two bottles of the same
 * wine are two legitimate rows — so the only thing that can recognise a
 * redelivery is the row id. `addItem` therefore takes one from the caller
 * (as `CheckInActor.log` does, keyed by the id its caller mints).
 * `addItem` alone falls back to `idempotencyKey(ctx, …)` (`lib/delivery.ts`),
 * derived from the delivery `OutboxActor` minted and so stable across its
 * at-least-once redeliveries — and null for anything but a genuine delivery,
 * so a request cannot pick its own row ids. `addItem` is the method B2's
 * `ItemOnboardingActor.confirm` calls (§2.1), so this is where its
 * "re-delivered twice … one cellar item" acceptance is actually paid for.
 *
 * ## No outbox row is written here
 *
 * Deliberately, and it is a finding rather than an omission: §2.1 lists no
 * `(system, outbox)` method for this aggregate, none of its tables has
 * an event trigger today, and its one cross-actor dependency —
 * `EmbeddingActor` for semantic sort — is the single synchronous entity →
 * search call §8.5 allows. This actor is an outbox *target*, not a source.
 */

import { randomUUID } from "node:crypto";
import type {
  ActorCategory,
  AddCellarItemInput,
  AddManyInput,
  BatchBottleResult,
  BatchEntryCode,
  BottleBefore,
  BottleLogSummaryDto,
  CappedList,
  CellarActorInterface,
  CellarDashboardArgs,
  CellarDashboardDto,
  CellarDto,
  CellarItemDto,
  CellarItemGroupDto,
  CellarItemGroupPage,
  CellarItemGroupsArgs,
  CellarItemSort,
  CellarItemSource,
  CellarItemStatus,
  CellarItemsArgs,
  CellarNameMatchesArgs,
  CellarSearchMeaning,
  CheckInDto,
  CreateCellarInput,
  Ctx,
  DeletedCellar,
  ImportCellarItemsInput,
  ImportCellarItemsResultDto,
  ImportMatchDto,
  ImportRowInput,
  InternalCellarActorInterface,
  ItemRef,
  ItemType,
  ItemTypeCountsDto,
  LeftCellar,
  MoveManyInput,
  Page,
  PageArgs,
  PermissionType,
  RemovedCellarItem,
  RestoreCellarItemInput,
  SetItemPercentageOptions,
  StampedBottlesInput,
  StarterCellarInput,
  TakenBackItemsDto,
  UndoManyInput,
  UpdateCellarInput,
  UpdateCellarItemInput,
} from "@cellar-assistant/contracts";
import {
  BATCH_PAGE_BOTTLES,
  BOTTLE_LOCATION_MAX,
  BOTTLE_PRICE_MAX,
  type BottleFreshness,
  type BottleFreshnessInput,
  CELLAR_ALMOST_EMPTY_AT,
  CELLAR_LOG_MONTHS,
  CELLAR_RECENT_DAYS,
  CELLAR_RESTORE_WINDOW_MS,
  CellarActorDescriptor,
  CLOSED_ONBOARDING_STATUSES,
  ConflictError,
  compareDrinkSoon,
  type DrinkSoonDto,
  declaredMethods,
  ForbiddenError,
  IMPORT_BOTTLES_MAX,
  ITEM_TYPES,
  isCellarItemSource,
  isItemType,
  NOT_YET_LEVEL,
  NotFoundError,
  offsetPage,
  openedDrinkSoon,
  orderOwnBottles,
  REVERSE_EDGE_CAP,
  requireReverseEdgeBatch,
  STARTER_CELLAR_NAME,
  type StyleFields,
  sealedDrinkSoon,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  cellarItems,
  cellarOwners,
  cellars,
  cellarTrash,
  checkIns,
  itemOnboardings,
  userSettings,
} from "@cellar-assistant/db";
import {
  and,
  eq,
  inArray,
  isNull,
  lt,
  notInArray,
  type SQL,
  sql,
} from "@cellar-assistant/db/orm";
import {
  bypassesPolicy,
  canSeeCellar,
  isOwner,
} from "@cellar-assistant/policy";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { absentRow, EntityActorBase } from "../lib/actor-base.ts";
import {
  heldImportResult,
  importWrittenBefore,
  matchImportRows,
  planImportRows,
  withWhatIsHere,
} from "../lib/cellar-import.ts";
import {
  CELLAR_CLOSE_NAME_THRESHOLD,
  CELLAR_NAME_THRESHOLD,
  countByMonth,
  groupInOrder,
  holdsWords,
  monthKey,
  monthsEndingAt,
  nameScores,
  narrowCandidates,
  resolveTimeZone,
  type SearchMatch,
} from "../lib/cellar-search.ts";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import { idempotencyKey } from "../lib/delivery.ts";
import { daprEmbedQuery, type EmbedQuery } from "../lib/embedding-client.ts";
import {
  requireBatchRunner,
  requireSignedIn,
  requireSystem,
} from "../lib/guards.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { ITEM_TABLES } from "../lib/item-bindings.ts";
import { itemNames } from "../lib/item-names.ts";
import { enqueueOutbox } from "../lib/outbox.ts";
import { OUTBOX_TARGETS } from "../lib/outbox-targets.ts";
import { starterCellarId } from "../lib/starter-cellar.ts";
import { correlationId } from "../lib/telemetry.ts";
import { placeIsVisible } from "../lib/unshared-places.ts";
import { requireUuid } from "../lib/uuid.ts";
import { vectorDistances } from "../lib/vectors.ts";
import {
  type CellarAccess,
  cellarVisibility,
  friendIdsOf,
  friendshipsOf,
  isCellarOwner,
  loadCellarAccess,
} from "../lib/visibility.ts";

type CellarRow = typeof cellars.$inferSelect;
type CellarItemRow = typeof cellarItems.$inferSelect;
/** A log that still points at one of this cellar's bottles. */
type BottleCheckInRow = {
  readonly id: string;
  readonly userId: string;
  readonly cellarItemId: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
};

export type CellarAggregate = {
  readonly cellar: CellarRow;
  /** `cellar_owners.user_id`; the creator is not among them. */
  readonly coOwnerIds: readonly string[];
  /** Every row, newest first. §2.1: a cellar is small enough to hold. */
  readonly items: readonly CellarItemRow[];
};

/** What `../lib/visibility.ts` decides a cellar's visibility and ownership from. */
const access = (aggregate: CellarAggregate): CellarAccess => ({
  createdById: aggregate.cellar.createdById,
  privacy: aggregate.cellar.privacy,
  coOwnerIds: aggregate.coOwnerIds,
});

/** `cellar_items`' item arc (`../lib/item-arcs.ts`). */
const ITEMS = ARCS.cellarItems;

/** The item a row holds. "Ensure exactly one item Id" makes a miss impossible. */
const itemRefOf = (row: CellarItemRow): ItemRef => ITEMS.requireRefOf(row);

const iso = (value: Date | null): string | null =>
  value === null ? null : value.toISOString();

const requiredIso = (value: Date): string => value.toISOString();

const sourceTypeOf = (value: string | null): CellarItemSource | null =>
  value !== null && isCellarItemSource(value) ? value : null;

/**
 * The declared methods that only read, which may skip the freshness probe
 * inside its window (`CellarActor.PROBE_WINDOW_MS`). A method not named here
 * probes on every call, so a new method is safe by default.
 */
const READ_METHODS: ReadonlySet<string> = new Set([
  "get",
  "items",
  "item",
  "bottleFor",
  "bottlesOf",
  "checkIns",
  "checkInsOf",
  "itemGroups",
  "dashboard",
  "drinkSoon",
  "myLogsOf",
  "nameMatches",
] satisfies (keyof CellarActorInterface)[]);

export class CellarActor
  extends EntityActorBase<CellarAggregate>
  implements CellarActorInterface, InternalCellarActorInterface
{
  static readonly category: ActorCategory = CellarActorDescriptor.category;

  /**
   * §8.5's one sanctioned synchronous entity → search call: `EmbeddingActor`,
   * through the shared adapter in `../lib/embedding-client.ts`. Injected, as
   * `FileActor`'s binding is, because the no-Dapr test harness has no
   * sidecar. The key it addresses (`embeddingActorId`, in contracts) has the
   * viewer deliberately *not* in the hash — the embedding of a phrase is the
   * same for everyone.
   */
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

  protected async loadAggregate(id: string): Promise<CellarAggregate | null> {
    const [cellar] = await this.db
      .select()
      .from(cellars)
      .where(eq(cellars.id, id));
    if (cellar === undefined) return null;

    const owners = await this.db
      .select({ userId: cellarOwners.userId })
      .from(cellarOwners)
      .where(eq(cellarOwners.cellarId, id));

    const items = await this.db
      .select()
      .from(cellarItems)
      .where(eq(cellarItems.cellarId, id))
      .orderBy(sql`${cellarItems.createdAt} desc, ${cellarItems.id} desc`);

    return {
      cellar,
      coOwnerIds: owners.map((owner) => owner.userId),
      items,
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Reads                                                                   */
  /* ---------------------------------------------------------------------- */

  async get(ctx: Ctx): Promise<CellarDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    return this.#visibleDto(ctx, aggregate);
  }

  /**
   * §2.1: `items(page, sort?, semanticQuery?)`. Sorting and paging happen over
   * the cached list, which is stable for the turn (`reload()` runs after every
   * write), so the offset cursor means the same thing on the next page.
   */
  async items(ctx: Ctx, args: CellarItemsArgs): Promise<Page<CellarItemDto>> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);

    // G2: filter before sorting and paging, so `totalCount` and the offset
    // cursor both describe the filtered list rather than short-paging it.
    const rows = filtered(aggregate.items, args.types, args.status);
    const query = args.semanticQuery?.trim();
    const dtos =
      query === undefined || query === ""
        ? await this.#sorted(rows, args.sort, ctx.viewerId)
        : await this.#semanticallySorted(ctx, rows, query);

    return offsetPage(dtos.map(this.#shown(ctx, aggregate)), args.page);
  }

  async checkIns(ctx: Ctx, page: PageArgs): Promise<Page<CheckInDto>> {
    const aggregate = this.requireAggregate();
    // The §1.6 decision, in one line. See the module doc.
    await this.requireVisible(ctx, aggregate);
    const rows = await this.#checkInsFor(aggregate.items.map((row) => row.id));
    return offsetPage(rows.map(toCheckInDto), page);
  }

  /**
   * UI parity G10: one bottle, by `cellar_items.id` — the old URL's meaning
   * (decision 1). Visibility first, then the lookup, so a bottle in a cellar
   * the viewer cannot see is the same `NotFoundError` as a missing one.
   */
  async item(ctx: Ctx, cellarItemId: string): Promise<CellarItemDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    return this.#shown(
      ctx,
      aggregate,
    )(toItemDto(this.#requireItem(cellarItemId), null));
  }

  /**
   * UI parity G10's redirect for a link carrying a catalog item id. Exactly
   * one non-empty bottle of the item → it; none non-empty and exactly one
   * emptied → that; anything else (two bottles, or none) → `null`, and the
   * client goes to the item page (decision 1).
   */
  async bottleFor(ctx: Ctx, item: ItemRef): Promise<CellarItemDto | null> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    if (!isItemType(item.type)) {
      throw new ValidationError(`not an item type: ${String(item.type)}`);
    }
    const wanted = String(item.id).toLowerCase();
    const bottles = aggregate.items.filter((row) => {
      const ref = itemRefOf(row);
      return ref.type === item.type && ref.id === wanted;
    });
    const active = bottles.filter((row) => row.emptyAt === null);
    const pool = active.length > 0 ? active : bottles;
    const [only, ...more] = pool;
    return only === undefined || more.length > 0
      ? null
      : this.#shown(ctx, aggregate)(toItemDto(only, null));
  }

  /**
   * X09 "Your bottles": every bottle of each item here, aligned to `items`,
   * from the cached aggregate — the same rows `bottleFor` picks one from —
   * filtered by `status` (default `ACTIVE`, as `items` defaults) and in
   * {@link orderOwnBottles}' order: open, then sealed, then finished.
   */
  async bottlesOf(
    ctx: Ctx,
    items: readonly ItemRef[],
    status?: CellarItemStatus | null,
  ): Promise<readonly (readonly CellarItemDto[])[]> {
    requireReverseEdgeBatch(items, "bottlesOf items");
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    for (const item of items) {
      if (!isItemType(item.type)) {
        throw new ValidationError(`not an item type: ${String(item.type)}`);
      }
    }
    const rows = filtered(aggregate.items, null, status);
    const shown = this.#shown(ctx, aggregate);
    return items.map((item) => {
      const wanted = String(item.id).toLowerCase();
      return orderOwnBottles(
        rows
          .filter((row) => {
            const ref = itemRefOf(row);
            return ref.type === item.type && ref.id === wanted;
          })
          .map((row) => shown(toItemDto(row, null))),
      );
    });
  }

  /**
   * UI parity G14: per-bottle check-ins from the cached aggregate, gated as
   * `checkIns` is. One call answers every bottle a page shows.
   */
  async checkInsOf(
    ctx: Ctx,
    cellarItemIds: readonly string[],
  ): Promise<readonly CappedList<CheckInDto>[]> {
    requireReverseEdgeBatch(cellarItemIds, "checkInsOf cellarItemIds");
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const mine = new Set(aggregate.items.map((row) => row.id));
    const wanted = cellarItemIds.map((id) => String(id).toLowerCase());
    // Newest first (`#checkInsFor`), and only this cellar's bottles: an id
    // from another cellar answers an empty list, as it always has.
    const all = await this.#checkInsFor(wanted.filter((id) => mine.has(id)));
    return wanted.map((cellarItemId) => {
      const rows = all.filter((row) => row.cellarItemId === cellarItemId);
      return {
        nodes: rows.slice(0, REVERSE_EDGE_CAP).map(toCheckInDto),
        totalCount: rows.length,
      };
    });
  }

  /* ---------------------------------------------------------------------- */
  /* X04: the cellar home                                                    */
  /* ---------------------------------------------------------------------- */

  /**
   * X04: the grid's list. The same filter as `items` (G2), then either the
   * sort or — with `search` — the narrowing (`../lib/cellar-search.ts`): name
   * matches, then meaning matches inside the tuned cutoff, and nothing else.
   * A search overrides the sort, except FINISHED_DESC (the diary), which
   * orders what the search kept by date.
   * Then identical bottles fold into one group ("×3"), which sits where its
   * best-placed bottle sat. Paged by group; `bottleCount` counts bottles.
   *
   * When the phrase cannot be embedded (no AI provider, out of allowance, a
   * model error) the page is name matches alone and says so (`meaning:
   * UNAVAILABLE`) — a search by name needs no model, and must not fail
   * because one is missing.
   */
  async itemGroups(
    ctx: Ctx,
    args: CellarItemGroupsArgs,
  ): Promise<CellarItemGroupPage> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);

    const rows = filtered(aggregate.items, args.types, args.status);
    const query = args.search?.trim() ?? "";
    let ordered: readonly Matched[];
    let meaning: CellarSearchMeaning = "NOT_ASKED";
    if (query === "") {
      ordered = (await this.#sorted(rows, args.sort, ctx.viewerId)).map(
        (dto) => ({
          dto,
          match: null,
        }),
      );
    } else {
      const searched = await this.#narrowed(ctx, rows, query);
      meaning = searched.meaning;
      const hits = searched.matches.map((hit) => ({
        dto: toItemDto(hit.value, hit.distance),
        match: hit.match,
      }));
      // The narrowing decides *which* bottles; the diary still reads by date,
      // so a search of Finished keeps its month headings in calendar order
      // (by relevance they came out as "March 2026", "October 2026", and so
      // on). Every other sort steps aside for the search's order: names first.
      ordered =
        args.sort === "FINISHED_DESC"
          ? [...hits].sort((a, b) => finishedDesc(a.dto, b.dto))
          : hits;
    }

    const shown = this.#shown(ctx, aggregate);
    const groups = toGroups(
      ordered.map((entry) => ({ ...entry, dto: shown(entry.dto) })),
      args.group ?? true,
    );
    return {
      ...offsetPage(groups, args.page),
      bottleCount: ordered.length,
      meaning,
    };
  }

  /**
   * X04 / D3: the dashboard above the grid — open, almost empty, finished
   * this month, recently added, and the logs poured per month. Bottles from
   * the cached aggregate; the logs read fresh (this actor does not write
   * them), only their timestamps, only the last {@link CELLAR_LOG_MONTHS}
   * months' worth. Months are cut in the viewer's zone, so a glass at 11 pm
   * on the 31st lands in the month the viewer lived it in.
   */
  async dashboard(
    ctx: Ctx,
    args: CellarDashboardArgs,
  ): Promise<CellarDashboardDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);

    const zone = resolveTimeZone(args.timeZone);
    const now = new Date();
    const current = monthKey(now, zone);
    const months = monthsEndingAt(current, CELLAR_LOG_MONTHS);
    const recentSince = now.getTime() - CELLAR_RECENT_DAYS * DAY_MS;

    const active = aggregate.items.filter((row) => row.emptyAt === null);
    const open = active.filter(isOpenRow);
    const finished = aggregate.items.filter((row) => row.emptyAt !== null);

    const ids = aggregate.items.map((row) => row.id);
    // A day of slack past the oldest month's start in any zone; the
    // bucketing drops whatever falls outside the months.
    const since = new Date(
      now.getTime() - (CELLAR_LOG_MONTHS * 31 + 1) * DAY_MS,
    );
    const logs =
      ids.length === 0
        ? []
        : await this.db
            .select({ createdAt: checkIns.createdAt })
            .from(checkIns)
            .where(
              and(
                inArray(checkIns.cellarItemId, ids),
                sql`${checkIns.createdAt} >= ${since.toISOString()}`,
              ),
            );

    return {
      bottleCount: active.length,
      openCount: open.length,
      almostEmptyCount: open.filter(
        (row) => Number(row.percentageRemaining) <= CELLAR_ALMOST_EMPTY_AT,
      ).length,
      finishedThisMonth: finished.filter(
        (row) =>
          row.emptyAt !== null && monthKey(row.emptyAt, zone) === current,
      ).length,
      finishedCount: finished.length,
      addedRecently: active.filter(
        (row) => row.createdAt.getTime() >= recentSince,
      ).length,
      logsByMonth: countByMonth(
        logs.map((log) => log.createdAt),
        months,
        zone,
      ),
      currentMonth: current,
      timeZone: zone,
    };
  }

  /**
   * ux-c L02 / L18: Drink soon. Opened bottles past their style's shortest
   * open life, most overdue first; then sealed ones whose window — the
   * owner's own dates, else the table's typical one — closes within the
   * horizon, soonest first. Both rules are `@cellar-assistant/contracts`'
   * (`openedDrinkSoon`, `sealedDrinkSoon`), the same ones Home runs, and
   * neither estimates anything: a style with no row and no date of the
   * owner's never appears (D29).
   *
   * Owners only — it reads their private dates — so a viewer who may merely
   * see the cellar gets `[]`, and one who may not see it the usual refusal.
   */
  async drinkSoon(ctx: Ctx, page: PageArgs): Promise<Page<DrinkSoonDto>> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    if (!this.#isOwner(ctx, aggregate)) return offsetPage([], page);
    const active = aggregate.items.filter((row) => row.emptyAt === null);
    if (active.length === 0) return offsetPage([], page);

    const styles = await itemStyles(this.db, active.map(itemRefOf));
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const soon: DrinkSoonDto[] = [];
    for (const row of active) {
      const ref = itemRefOf(row);
      const style = styles.get(ref.id);
      if (style === undefined) continue; // the item row is gone
      const bottle = toItemDto(row, null);
      if (row.openAt !== null) {
        const state = openedDrinkSoon(ref.type, style.fields, bottle, now);
        if (state === null) continue;
        soon.push({
          bottle,
          reason: "OPENED",
          urgency: state.urgency === "past" ? "PAST" : "NOW",
          openDays: state.openDays,
          openLifeDays: [state.entry.fromDays, state.entry.untilDays],
          window: null,
          typicalFor: state.entry.label,
          ratio: state.ratio,
        });
        continue;
      }
      const state = sealedDrinkSoon(
        ref.type,
        style.fields,
        {
          packagedOn: bottle.packagedOn,
          acquiredOn: bottle.acquiredOn,
          openedAt: null,
          vintageYear: style.vintageYear,
          drinkFrom: bottle.drinkFrom,
          drinkUntil: bottle.drinkUntil,
          emptyAt: bottle.emptyAt,
        },
        today,
      );
      if (state === null) continue;
      soon.push({
        bottle,
        reason: "SEALED",
        urgency: state.urgency === "past" ? "PAST" : "SOON",
        openDays: null,
        openLifeDays: null,
        window: state.window,
        typicalFor: state.entry?.label ?? null,
        ratio: null,
      });
    }
    return offsetPage(soon.sort(compareDrinkSoon), page);
  }

  /**
   * X04: the Finished diary's "your log" — the viewer's **own** logs from
   * each bottle, never a co-owner's or a friend's (their notes are theirs;
   * `checkIns` already tells the cellar *that* they drank). Gated on the
   * cellar, like every read here.
   */
  async myLogsOf(
    ctx: Ctx,
    cellarItemIds: readonly string[],
  ): Promise<readonly BottleLogSummaryDto[]> {
    requireReverseEdgeBatch(cellarItemIds, "myLogsOf cellarItemIds");
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const wanted = cellarItemIds.map((id) => String(id).toLowerCase());
    const viewer = ctx.viewerId;
    const mine = new Set(aggregate.items.map((row) => row.id));
    const asked = wanted.filter((id) => mine.has(id));
    const rows =
      viewer === null || asked.length === 0
        ? []
        : await this.db
            .select({
              cellarItemId: checkIns.cellarItemId,
              createdAt: checkIns.createdAt,
              score: checkIns.score,
              note: checkIns.note,
            })
            .from(checkIns)
            .where(
              and(
                inArray(checkIns.cellarItemId, asked),
                eq(checkIns.userId, viewer),
              ),
            )
            .orderBy(sql`${checkIns.createdAt} desc, ${checkIns.id} desc`);
    return wanted.map((cellarItemId) =>
      summariseLogs(rows.filter((row) => row.cellarItemId === cellarItemId)),
    );
  }

  /**
   * X04's fan-out: bottles still here whose item name matches `search`,
   * grouped, best first — no embedding, so `services/api` can ask every
   * cellar the viewer owns for the price of a trigram read each.
   */
  async nameMatches(
    ctx: Ctx,
    args: CellarNameMatchesArgs,
  ): Promise<readonly CellarItemGroupDto[]> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const query = String(args.search ?? "").trim();
    if (query === "") return [];
    if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 20) {
      throw new ValidationError(
        `limit must be an integer from 1 to 20, got ${args.limit}`,
      );
    }
    const rows = aggregate.items.filter((row) => row.emptyAt === null);
    const matches = await this.#namedOnly(ctx, rows, query);
    const shown = this.#shown(ctx, aggregate);
    const groups = toGroups(
      matches.map((hit) => ({
        dto: shown(toItemDto(hit.value, hit.distance)),
        match: hit.match,
      })),
      true,
    );
    return groups.slice(0, args.limit);
  }

  /**
   * The narrowing over `rows` (`../lib/cellar-search.ts`): name scores and,
   * when the phrase can be embedded, vector distances.
   */
  async #narrowed(
    ctx: Ctx,
    rows: readonly CellarItemRow[],
    query: string,
  ): Promise<{
    readonly matches: readonly SearchMatch<CellarItemRow>[];
    readonly meaning: CellarSearchMeaning;
  }> {
    if (rows.length === 0) return { matches: [], meaning: "USED" };
    const refs = rows.map(itemRefOf);
    const [scores, distances] = await Promise.all([
      nameScores(this.db, refs, query),
      this.#embed(ctx, query).then(
        (vector) => vectorDistances(this.db, refs, vector),
        // A model that is missing, out of allowance or failing costs the
        // meaning arm, not the search: names need no model.
        () => null,
      ),
    ]);
    return {
      matches: narrowCandidates(
        candidatesOf(rows, this.#ownersPhrase(ctx, query)),
        scores,
        distances,
        {
          nameThreshold: CELLAR_NAME_THRESHOLD,
          closeNameThreshold: CELLAR_CLOSE_NAME_THRESHOLD,
        },
      ),
      meaning: distances === null ? "UNAVAILABLE" : "USED",
    };
  }

  /**
   * Name matches alone — `nameMatches`' path, which must never reach a model
   * (`MODEL_BACKED_FIELDS` derives that from this method not calling
   * `#embed`).
   */
  async #namedOnly(
    ctx: Ctx,
    rows: readonly CellarItemRow[],
    query: string,
  ): Promise<readonly SearchMatch<CellarItemRow>[]> {
    if (rows.length === 0) return [];
    const scores = await nameScores(this.db, rows.map(itemRefOf), query);
    return narrowCandidates(
      candidatesOf(rows, this.#ownersPhrase(ctx, query)),
      scores,
      null,
      { nameThreshold: CELLAR_NAME_THRESHOLD },
    );
  }

  /** A location is its owners' to read (`#shown`), so also to search. */
  #ownersPhrase(ctx: Ctx, query: string): string | null {
    return this.#isOwner(ctx, this.requireAggregate()) ? query : null;
  }

  /* ---------------------------------------------------------------------- */
  /* The cellar itself                                                       */
  /* ---------------------------------------------------------------------- */

  /**
   * The caller mints `cellarId` and addresses `CellarActor(cellarId)` before
   * any row exists — the same provisional-id pattern as `FileActor` (§2.1).
   */
  async create(ctx: Ctx, input: CreateCellarInput): Promise<CellarDto> {
    const creator = ctx.viewerId;
    if (creator === null) {
      throw new ForbiddenError("sign in to create a cellar");
    }
    if (this.aggregate !== null) {
      throw new ConflictError(`cellar ${this.key} already exists`);
    }
    const name = requireName(input.name);
    const coOwnerIds = normaliseOwners(input.coOwnerIds ?? [], creator);
    await this.#requireFriends(creator, coOwnerIds);
    // H-119 / FR-21: no privacy given is the creator's account default
    // (`user_settings`, UserActor's — read fresh, never cached, §1.3); no
    // settings row is the column default, PRIVATE. Only a new cellar reads
    // it: nothing here or anywhere rewrites an existing cellar's privacy.
    const privacy =
      input.privacy ?? (await this.#defaultPrivacyOf(creator)) ?? undefined;
    const placeId =
      input.placeId === undefined
        ? undefined
        : await this.#requirePlace(ctx, input.placeId);

    await this.tx(async (tx) => {
      await tx.insert(cellars).values({
        id: this.key,
        name,
        createdById: creator,
        ...(privacy === undefined ? {} : { privacy }),
        ...(placeId === undefined ? {} : { placeId }),
      });
      if (coOwnerIds.length > 0) {
        await tx
          .insert(cellarOwners)
          .values(coOwnerIds.map((userId) => ({ cellarId: this.key, userId })));
      }
    });
    await this.reload();
    return this.#toDto(this.requireAggregate());
  }

  async #defaultPrivacyOf(userId: string): Promise<PermissionType | null> {
    const [row] = await this.db
      .select({ privacy: userSettings.defaultCellarPrivacy })
      .from(userSettings)
      .where(eq(userSettings.userId, userId));
    return row?.privacy ?? null;
  }

  /* ---------------------------------------------------------------------- */
  /* Batches (qa2 PR 2): from `BottleBatchJobActor` only                     */
  /* ---------------------------------------------------------------------- */

  /*
   * Each is one transaction over at most {@link BATCH_PAGE_BOTTLES} bottles,
   * locked first, and answers for every bottle it was given: a refusal is a
   * code, never a throw. Whose bottles these are is asked of `actorUserId`,
   * whatever context came, and of Postgres, not the cached aggregate (B3).
   *
   * `cellar_items.batch_id` is what makes a repeat safe (B4). A batch sets it
   * and every write by a person clears it, so a bottle that still carries this
   * batch's id is one it wrote and nobody touched since. Undoing a later batch
   * gives the bottle back the id it had, so the earlier one can be undone too.
   */

  async addMany(
    ctx: Ctx,
    input: AddManyInput,
  ): Promise<readonly BatchBottleResult[]> {
    requireBatchRunner(ctx, input.actorUserId, "addMany");
    const bottles = requireBatchPage(input.bottles);
    const values = bottles.map((bottle) => ({
      id: bottle.cellarItemId,
      cellarId: this.key,
      createdBy: input.actorUserId,
      batchId: input.batchId,
      ...bottleColumns(bottle),
    }));
    // X27, as `addItem`: a place they cannot see is one that is not there.
    const runner = userCtx(input.actorUserId, correlationId(ctx));
    const hidden = new Set<string>();
    for (const placeId of new Set(values.map((row) => row.sourcePlaceId))) {
      if (placeId !== null && !(await placeIsVisible(this.db, runner, placeId)))
        hidden.add(placeId);
    }
    const insertable = values.filter(
      ({ sourcePlaceId }) =>
        sourcePlaceId === null || !hidden.has(sourcePlaceId),
    );
    const results = await this.tx(async (tx) => {
      const writable = this.#writableIn(tx, input.actorUserId);
      if ((await writable(this.key)) && insertable.length > 0) {
        await tx
          .insert(cellarItems)
          .values(insertable)
          .onConflictDoNothing({ target: cellarItems.id });
      }
      const rows = await lockBatchRows(tx, bottles);
      return await Promise.all(
        bottles.map(async ({ cellarItemId }): Promise<BatchBottleResult> => {
          const row = rows.get(cellarItemId);
          if (row === undefined || !(await writable(row.cellarId))) {
            return refused(cellarItemId, "NOT_FOUND");
          }
          // Edited, poured or moved since a first delivery put it in: it is
          // still this batch's bottle, but no longer one Undo may take.
          return done(
            cellarItemId,
            row.batchId === input.batchId ? row.updatedAt : null,
          );
        }),
      );
    });
    await this.reload();
    return results;
  }

  async moveMany(
    ctx: Ctx,
    input: MoveManyInput,
  ): Promise<readonly BatchBottleResult[]> {
    requireBatchRunner(ctx, input.actorUserId, "moveMany");
    const to = requireUuid(input.toCellarId, "toCellarId");
    const location = bottleLocation(input.location);
    return this.#writeMany(input, {
      destination: to,
      settled: (row) => row.cellarId === to,
      write: sql`cellar_id = ${to}::uuid, location = ${location}`,
    });
  }

  /** What {@link emptyItem} does to each. */
  async finishMany(
    ctx: Ctx,
    input: StampedBottlesInput,
  ): Promise<readonly BatchBottleResult[]> {
    requireBatchRunner(ctx, input.actorUserId, "finishMany");
    return this.#writeMany(input, {
      destination: null,
      settled: (row) => row.finished,
      write: sql`
        empty_at = now(),
        open_at = coalesce(open_at, now()),
        level_before_empty = nullif(percentage_remaining, 0),
        percentage_remaining = 0`,
    });
  }

  /**
   * At the level each was finished at, else at {@link NOT_YET_LEVEL} where
   * none was kept, as "Put back" on one bottle does. One that finishing opened (both dates the same instant) is sealed
   * again.
   */
  async putBackMany(
    ctx: Ctx,
    input: StampedBottlesInput,
  ): Promise<readonly BatchBottleResult[]> {
    requireBatchRunner(ctx, input.actorUserId, "putBackMany");
    return this.#writeMany(input, {
      destination: null,
      settled: (row) => !row.finished,
      write: sql`
        empty_at = null,
        open_at = nullif(open_at, empty_at),
        percentage_remaining = case
          when percentage_remaining > 0 then percentage_remaining
          else coalesce(level_before_empty, ${NOT_YET_LEVEL})
        end,
        level_before_empty = null`,
    });
  }

  /** The three that change bottles which are there: all but the change itself. */
  async #writeMany(
    input: StampedBottlesInput,
    act: {
      /** The cellar they go to, whose owner the person must be too. */
      readonly destination: string | null;
      /** There is nothing to do. */
      readonly settled: (row: BatchRow) => boolean;
      /** The `set` list, without the batch's own mark. */
      readonly write: SQL;
    },
  ): Promise<readonly BatchBottleResult[]> {
    const { batchId, actorUserId } = input;
    const bottles = requireBatchPage(input.bottles);
    const results = await this.tx(async (tx) => {
      const writable = this.#writableIn(tx, actorUserId);
      // Cellars before bottles, the order deleting a cellar locks them in.
      await writable(this.key);
      const mayLand =
        act.destination === null || (await writable(act.destination));
      const rows = await lockBatchRows(tx, bottles);
      const answers = new Map<string, BatchBottleResult>();
      const todo: string[] = [];
      for (const { cellarItemId } of bottles) {
        const row = rows.get(cellarItemId);
        if (row === undefined || !(await writable(row.cellarId))) {
          answers.set(cellarItemId, refused(cellarItemId, "NOT_FOUND"));
        } else if (row.batchId === batchId && act.settled(row)) {
          answers.set(cellarItemId, done(cellarItemId, row.updatedAt));
        } else if (row.cellarId === this.key && act.settled(row)) {
          answers.set(cellarItemId, {
            cellarItemId,
            status: "SKIPPED",
            code: "ALREADY_THERE",
            afterStamp: null,
          });
        } else if (row.cellarId !== this.key || !row.stampHolds) {
          answers.set(cellarItemId, refused(cellarItemId, "CHANGED"));
        } else if (!mayLand) {
          answers.set(cellarItemId, refused(cellarItemId, "NOT_FOUND"));
        } else {
          todo.push(cellarItemId);
        }
      }
      if (todo.length > 0) {
        const { rows: written } = await tx.execute<{
          id: string;
          stamp: string;
        }>(sql`
          update public.cellar_items
          set ${act.write}, batch_id = ${batchId}::uuid
          where ${inArray(cellarItems.id, todo)}
          returning id, updated_at::text as stamp
        `);
        for (const { id, stamp } of written) answers.set(id, done(id, stamp));
      }
      return bottles.map(
        ({ cellarItemId }) =>
          answers.get(cellarItemId) ?? refused(cellarItemId, "FAILED"),
      );
    });
    await this.reload();
    return results;
  }

  /**
   * Untouched (B5): this batch wrote it last, its `updated_at` is the one that
   * write left, and no check-in that names it was made or edited since. A
   * check-in may be dated in the past, so its `updated_at` counts too.
   *
   * What a later batch wrote and its undo took back counts as untouched: that
   * undo restored this batch's mark, and the later batch's entry says it had
   * found the bottle at the stamp this one left.
   *
   * A repeat knows its own work by its result: the bottle is as `restore` has
   * it, or the one to delete is gone. Where a later batch made it so, it is
   * that batch's: `CHANGED`, until it is undone.
   */
  async undoMany(
    ctx: Ctx,
    input: UndoManyInput,
  ): Promise<readonly BatchBottleResult[]> {
    requireBatchRunner(ctx, input.actorUserId, "undoMany");
    const { batchId, actorUserId } = input;
    const bottles = requireBatchPage(input.bottles);
    const results = await this.tx(async (tx) => {
      const writable = this.#writableIn(tx, actorUserId);
      await writable(this.key);
      for (const { restore } of bottles) {
        if (restore !== null) await writable(restore.cellarId);
      }
      const rows = await lockBatchRows(
        tx,
        bottles.map(({ cellarItemId, afterStamp, restore }) => ({
          cellarItemId,
          stamp: afterStamp,
          restore,
        })),
        batchId,
      );
      const verdicts = new Map<string, UndoVerdict>();
      const heldGroups = new Set<string>();
      for (const { cellarItemId, restore, group } of bottles) {
        const verdict = await undoVerdict({
          row: rows.get(cellarItemId),
          restore,
          batchId,
          here: this.key,
          writable,
        });
        verdicts.set(cellarItemId, verdict);
        if (group != null && verdict.stays !== undefined) heldGroups.add(group);
      }
      const answers = new Map<string, BatchBottleResult>();
      const remove: string[] = [];
      const restores: (BottleBefore & { readonly id: string })[] = [];
      for (const { cellarItemId, restore, group } of bottles) {
        const verdict = verdicts.get(cellarItemId);
        const stays =
          verdict?.stays ??
          (group != null && heldGroups.has(group) ? "CHANGED" : undefined);
        if (stays !== undefined) {
          answers.set(cellarItemId, stayed(cellarItemId, stays));
        } else if (verdict?.already === true) {
          answers.set(cellarItemId, undone(cellarItemId, null));
        } else if (restore === null) {
          remove.push(cellarItemId);
          answers.set(cellarItemId, undone(cellarItemId, null));
        } else {
          restores.push({ ...restore, id: cellarItemId });
        }
      }
      if (remove.length > 0) {
        await tx.delete(cellarItems).where(inArray(cellarItems.id, remove));
      }
      if (restores.length > 0) {
        const { rows: written } = await tx.execute<{
          id: string;
          stamp: string;
        }>(sql`
          update public.cellar_items as c
          set cellar_id = b."cellarId",
              location = b."location",
              percentage_remaining = b."percentageRemaining",
              open_at = b."openAt",
              empty_at = b."emptyAt",
              level_before_empty = b."levelBeforeEmpty",
              batch_id = b."batchId"
          from jsonb_to_recordset(${JSON.stringify(restores)}::jsonb) as b(
            id uuid, "cellarId" uuid, "location" text,
            "percentageRemaining" numeric, "openAt" timestamptz,
            "emptyAt" timestamptz, "levelBeforeEmpty" numeric,
            "batchId" uuid
          )
          where c.id = b.id
          returning c.id, c.updated_at::text as stamp
        `);
        for (const { id, stamp } of written) answers.set(id, undone(id, stamp));
      }
      return bottles.map(
        ({ cellarItemId }) =>
          answers.get(cellarItemId) ?? stayed(cellarItemId, "FAILED"),
      );
    });
    await this.reload();
    return results;
  }

  /** Whether this person may write each cellar, asked once per cellar. */
  #writableIn(
    tx: DbOrTx,
    userId: string,
  ): (cellarId: string) => Promise<boolean> {
    const known = new Map<string, Promise<boolean>>();
    return (cellarId) => {
      const answer =
        known.get(cellarId) ?? this.#mayWrite(tx, cellarId, userId);
      known.set(cellarId, answer);
      return answer;
    };
  }

  /** Creator or co-owner, read now; the lock keeps the cellar until we commit. */
  async #mayWrite(
    tx: DbOrTx,
    cellarId: string,
    userId: string,
  ): Promise<boolean> {
    await tx
      .select({ id: cellars.id })
      .from(cellars)
      .where(eq(cellars.id, cellarId))
      .for("key share");
    const target = await loadCellarAccess(tx, cellarId);
    return target !== null && isCellarOwner(target, userId);
  }

  /**
   * N15 — a brand-new account's first cellar, "My Cellar", PRIVATE.
   *
   * Reached only through the outbox (`InternalCellarActorInterface`):
   * better-auth's `user.create` hook enqueues it at
   * `starterCellarId(ownerId)`. The row runs as `system`, so the guards are
   * here rather than in a policy check that would open on it:
   *
   *   - `system` only — no request, not even an admin's, makes a cellar for
   *     someone else this way;
   *   - this actor's key must be the one derived from `ownerId`, so a row
   *     cannot plant a cellar for one user at an id chosen for another;
   *   - idempotent: delivery is at least once, and a second run finds the
   *     cellar (in the aggregate, or as a conflicting insert) and stops.
   *
   * A user who later deletes it is not given another: the hook runs on
   * account creation and nowhere else.
   */
  async createStarter(ctx: Ctx, input: StarterCellarInput): Promise<void> {
    requireSystem(ctx, "only the outbox makes a starter cellar");
    const ownerId = requireUuid(input.ownerId, "ownerId");
    if (this.key !== starterCellarId(ownerId)) {
      throw new ValidationError(
        `cellar ${this.key} is not ${ownerId}'s starter cellar`,
      );
    }
    if (this.aggregate !== null) return;
    await this.tx(async (tx) => {
      await tx
        .insert(cellars)
        .values({
          id: this.key,
          name: STARTER_CELLAR_NAME,
          createdById: ownerId,
          privacy: "PRIVATE",
        })
        .onConflictDoNothing({ target: cellars.id });
    });
    await this.reload();
  }

  /**
   * §2.1: "replaces the delete-all/re-insert owner pattern with a set diff in
   * one transaction".
   *
   * The header write and both halves of the owner diff are one `this.tx()`, so
   * a co-owner id that does not resolve (the FK rejects it) rolls the rename
   * back with it. An added co-owner must be the creator's friend (L10); one
   * already in the set is kept whatever has happened since.
   */
  async update(ctx: Ctx, input: UpdateCellarInput): Promise<CellarDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);

    const header: {
      name?: string;
      privacy?: PermissionType;
      placeId?: string | null;
    } = {};
    if (input.name !== undefined) header.name = requireName(input.name);
    if (input.privacy !== undefined) header.privacy = input.privacy;
    // H5-186: any owner (checked above) may set where the cellar is, to a
    // place they may see; `null` clears it.
    if (input.placeId !== undefined) {
      header.placeId =
        input.placeId === null
          ? null
          : await this.#requirePlace(ctx, input.placeId);
    }

    let diff: { added: string[]; removed: string[] } | null = null;
    if (input.coOwnerIds !== undefined) {
      const next = new Set(
        normaliseOwners(input.coOwnerIds, aggregate.cellar.createdById),
      );
      const current = new Set(aggregate.coOwnerIds);
      const added = [...next].filter((id) => !current.has(id));
      const removed = [...current].filter((id) => !next.has(id));
      // The edit form always sends the whole owner set, so a co-owner who only
      // renamed the cellar sends the set unchanged. That is not a change of
      // owners and needs no creator: refusing it made the form unsavable for
      // every co-owner. Any real change — one id added or removed — still
      // does (module doc: only the creator decides who can see the cellar).
      if (added.length > 0 || removed.length > 0) {
        await this.#requireCreator(ctx, aggregate, "change a cellar's owners");
        await this.#requireFriends(aggregate.cellar.createdById, added);
        diff = { added, removed };
      }
    }

    if (Object.keys(header).length === 0 && diff === null) {
      return this.#visibleDto(ctx, aggregate);
    }

    await this.tx(async (tx) => {
      if (Object.keys(header).length > 0) {
        await tx
          .update(cellars)
          .set({ ...header, updatedAt: new Date() })
          .where(eq(cellars.id, this.key));
      }
      if (diff !== null && diff.removed.length > 0) {
        await tx
          .delete(cellarOwners)
          .where(
            and(
              eq(cellarOwners.cellarId, this.key),
              inArray(cellarOwners.userId, diff.removed),
            ),
          );
      }
      if (diff !== null && diff.added.length > 0) {
        await tx
          .insert(cellarOwners)
          .values(diff.added.map((userId) => ({ cellarId: this.key, userId })));
      }
    });
    await this.reload();
    return this.#visibleDto(ctx, this.requireAggregate());
  }

  /**
   * Creator only, and refuses a cellar that still holds items.
   *
   * Every foreign key into `cellars` and `cellar_items` is `ON DELETE
   * RESTRICT`, so a cascading delete would have to be written out by hand
   * here — and a single call that silently removes a collection, its history
   * and its co-owners is a footgun, not a feature. It would also be unbounded,
   * which §1.5 forbids: emptying a thousand-bottle cellar is a job actor's
   * work, not a request turn's.
   */
  async delete(ctx: Ctx): Promise<DeletedCellar> {
    const aggregate = this.requireAggregate();
    await this.#requireCreator(ctx, aggregate, "delete a cellar");
    if (aggregate.items.length > 0) {
      // CEL-18: `itemCount` no longer counts emptied bottles, but they still
      // block the delete (their rows hold the finished diary), so name both.
      const inCellar = activeCounts(aggregate.items).total;
      throw new ConflictError(
        `cellar ${this.key} still holds ${inCellar} bottle(s) and ` +
          `${aggregate.items.length - inCellar} finished; remove them first`,
      );
    }

    const { name, privacy, placeId, createdById, createdAt } = aggregate.cellar;
    const trashed = {
      name,
      privacy,
      placeId,
      createdById,
      createdAt,
      coOwnerIds: [...aggregate.coOwnerIds],
      deletedAt: new Date(),
    };
    await this.tx(async (tx) => {
      await purgeExpiredTrash(tx, createdById);
      // Locked first, so no draft can join the cellar after they are read.
      await tx
        .select({ id: cellars.id })
        .from(cellars)
        .where(eq(cellars.id, this.key))
        .for("update");
      // The foreign key takes each draft out of the cellar (SET NULL).
      const drafts = await tx
        .select({ id: itemOnboardings.id })
        .from(itemOnboardings)
        .where(
          and(
            eq(itemOnboardings.cellarId, this.key),
            notInArray(itemOnboardings.status, [...CLOSED_ONBOARDING_STATUSES]),
          ),
        );
      const kept = { ...trashed, draftIds: drafts.map((draft) => draft.id) };
      await tx
        .insert(cellarTrash)
        .values({ id: this.key, ...kept })
        .onConflictDoUpdate({ target: cellarTrash.id, set: kept });
      await tx.delete(cellarOwners).where(eq(cellarOwners.cellarId, this.key));
      await tx.delete(cellars).where(eq(cellars.id, this.key));
    });
    this.setAggregate(null);
    return { id: this.key };
  }

  /**
   * CELLAR-14: Undo for `delete`, under the cellar's own id, so links to it
   * work again. Anyone but its creator gets the answer an unknown id gets,
   * and so does the creator once the window has passed.
   *
   * Its To finish drafts follow through the outbox, a moment later: a draft
   * is `ItemOnboardingActor`'s row to write (`returnToCellar`).
   */
  async restore(ctx: Ctx): Promise<CellarDto> {
    if (this.aggregate !== null) {
      // A second Undo: it is back already.
      await this.#requireCreator(ctx, this.aggregate, "restore a cellar");
      return this.#visibleDto(ctx, this.aggregate);
    }
    const viewer = ctx.viewerId;
    if (viewer !== null) {
      await purgeExpiredTrash(this.db, viewer);
      const [gone] = await this.db
        .select()
        .from(cellarTrash)
        .where(
          and(
            eq(cellarTrash.id, this.key),
            eq(cellarTrash.createdById, viewer),
          ),
        );
      if (gone !== undefined) {
        const friendIds = new Set(
          friendIdsOf(viewer, await friendshipsOf(this.db, viewer)),
        );
        const coOwnerIds = gone.coOwnerIds.filter((id) => friendIds.has(id));
        const placeId =
          gone.placeId !== null &&
          (await placeIsVisible(this.db, ctx, gone.placeId))
            ? gone.placeId
            : null;
        await this.tx(async (tx) => {
          await tx.insert(cellars).values({
            id: this.key,
            name: gone.name,
            privacy: gone.privacy,
            createdById: viewer,
            createdAt: gone.createdAt,
            placeId,
          });
          if (coOwnerIds.length > 0) {
            await tx
              .insert(cellarOwners)
              .values(
                coOwnerIds.map((userId) => ({ cellarId: this.key, userId })),
              );
          }
          for (const draftId of gone.draftIds) {
            await enqueueOutbox(
              tx,
              OUTBOX_TARGETS["ItemOnboardingActor.returnToCellar"],
              { targetId: draftId, payload: { cellarId: this.key } },
              { attributeTo: ctx },
            );
          }
          await tx.delete(cellarTrash).where(eq(cellarTrash.id, this.key));
        });
        await this.reload();
      }
    }
    return this.#visibleDto(ctx, this.requireAggregate());
  }

  /**
   * CELLAR-19: a co-owner takes themselves out; `update` keeps the owner set
   * the creator's. Their bottles stay: they belong to the cellar.
   */
  async leave(ctx: Ctx): Promise<LeftCellar> {
    const aggregate = this.requireAggregate();
    const viewer = ctx.viewerId;
    await this.requireAllowed(
      ctx,
      isCellarOwner(access(aggregate), viewer),
      `cellar ${this.key} is not yours to leave`,
      aggregate,
    );
    if (viewer === null || viewer === aggregate.cellar.createdById) {
      throw new ConflictError("the cellar's creator cannot leave it");
    }
    await this.tx(async (tx) => {
      await tx
        .delete(cellarOwners)
        .where(
          and(
            eq(cellarOwners.cellarId, this.key),
            eq(cellarOwners.userId, viewer),
          ),
        );
    });
    await this.reload();
    return { id: this.key };
  }

  /* ---------------------------------------------------------------------- */
  /* Items                                                                   */
  /* ---------------------------------------------------------------------- */

  /**
   * §8.4: the row id **is** the idempotency key. A re-delivered call with the
   * same `cellarItemId` (or the same outbox row id) returns the existing row
   * and writes nothing.
   */
  async addItem(ctx: Ctx, input: AddCellarItemInput): Promise<CellarItemDto> {
    const cellarItemId =
      input.cellarItemId ??
      idempotencyKey(ctx, "CellarActor.addItem:cellar-item") ??
      randomUUID();
    return await this.#insertItem(ctx, { ...input, cellarItemId }, null);
  }

  /**
   * J-44 (MC-import): each row's catalogue look-alikes (`lib/cellar-import.ts`).
   * Asked of the cellar the rows are going into, so only someone who may add
   * to it may ask: creator or co-owner, like `addItem`.
   */
  async importMatches(
    ctx: Ctx,
    rows: readonly ImportRowInput[],
  ): Promise<readonly ImportMatchDto[]> {
    requireSignedIn(ctx, "import into a cellar");
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const userId = ctx.viewerId;
    return await this.tx(async (tx) => {
      const matches = await matchImportRows(tx, rows);
      return userId === null
        ? matches
        : await withWhatIsHere(tx, this.key, userId, rows, matches);
    });
  }

  /**
   * J-44 (MC-import): every row checked before any is written, then the
   * matched rows' bottles in one transaction. Creator or co-owner, like
   * `addItem`; the bottles are the caller's. Each unmatched row's `draftId`
   * is answered, not written: the draft is `ItemOnboardingActor`'s row
   * (`openImportDraft`, which the API calls next). Idempotent on (importId,
   * rowIndex): every id is derived (`lib/cellar-import.ts`).
   */
  async importItems(
    ctx: Ctx,
    input: ImportCellarItemsInput,
  ): Promise<ImportCellarItemsResultDto> {
    const userId = ctx.viewerId;
    if (userId === null) {
      throw new ForbiddenError("sign in to import into a cellar");
    }
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const { plan, replayed } = await this.tx(async (tx) => {
      const planned = await planImportRows(tx, {
        cellarId: this.key,
        userId,
        importId: input.importId,
        rows: input.rows,
      });
      // F-38: a replay writes no bottle, so one removed since stays removed.
      // F-62 (FR-10): it answers what is held, not what the page asked for.
      if (await importWrittenBefore(tx, planned)) {
        return {
          plan: { ...planned, result: await heldImportResult(tx, planned) },
          replayed: true,
        };
      }
      // Postgres takes 65,535 bind parameters a statement; 500 rows is far
      // under it at every column this sets.
      const batch = 500;
      for (let i = 0; i < planned.bottles.length; i += batch) {
        await tx
          .insert(cellarItems)
          .values(
            planned.bottles.slice(i, i + batch).map((bottle) => ({
              id: bottle.id,
              cellarId: this.key,
              createdBy: userId,
              ...ITEMS.values(bottle.item),
              percentageRemaining: 100,
              sourceType: "import",
            })),
          )
          .onConflictDoNothing({ target: cellarItems.id });
      }
      return { plan: planned, replayed: false };
    });
    // A replay's bottles held nowhere were removed since (F-38), not lost.
    if (plan.bottles.length > 0 && !replayed) {
      await this.reload();
      const here = new Set(this.requireAggregate().items.map((row) => row.id));
      // An id held by a bottle in another cellar was skipped above. Each id
      // names this cellar, so that bottle is this import's, moved since (a
      // move keeps the id): it was written, and a replay must go on to open
      // the drafts a failed try left (F-3). An id held nowhere is a bottle
      // the insert did not write, and is refused rather than reported.
      const away = plan.bottles
        .map((bottle) => bottle.id)
        .filter((id) => !here.has(id));
      const elsewhere =
        away.length === 0
          ? new Set<string>()
          : new Set(
              (
                await this.db
                  .select({ id: cellarItems.id })
                  .from(cellarItems)
                  .where(inArray(cellarItems.id, away))
              ).map((row) => String(row.id).toLowerCase()),
            );
      const stray = plan.bottles.find(
        (bottle) =>
          !here.has(bottle.id) && !elsewhere.has(bottle.id.toLowerCase()),
      );
      if (stray !== undefined) {
        throw new ConflictError(
          `cellar item ${stray.id} is not in cellar ${this.key}`,
        );
      }
    }
    return plan.result;
  }

  /**
   * F-79: Undo for `removeItem`. `addItem`'s write with the removed row's own
   * id and `createdAt`, so the bottle comes back where it was in the list.
   */
  async restoreItem(
    ctx: Ctx,
    input: RestoreCellarItemInput,
  ): Promise<CellarItemDto> {
    const createdAt = parseInstant(input.createdAt, "createdAt");
    if (createdAt === null || createdAt.getTime() > Date.now()) {
      throw new ValidationError("createdAt must be a past instant");
    }
    return await this.#insertItem(
      ctx,
      {
        ...input,
        cellarItemId: requireUuid(input.cellarItemId, "cellarItemId"),
      },
      createdAt,
    );
  }

  async #insertItem(
    ctx: Ctx,
    input: AddCellarItemInput,
    createdAt: Date | null,
  ): Promise<CellarItemDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);

    const createdBy = bypassesPolicy(ctx)
      ? (input.createdBy ?? ctx.viewerId)
      : ctx.viewerId;
    if (createdBy === null || createdBy === undefined) {
      throw new ValidationError(
        "addItem needs a creator: sign in, or pass `createdBy` on a system call",
      );
    }
    const itemId = requireUuid(input.item.id, "item.id");
    const cellarItemId = requireUuid(
      input.cellarItemId ?? randomUUID(),
      "cellarItemId",
    );

    const existing = aggregate.items.find((row) => row.id === cellarItemId);
    if (existing !== undefined) return this.#sameBottle(existing, itemId);

    // X27: a source place the caller cannot see — somebody else's place
    // still under review — is answered as an unknown one, rather than
    // accepted by the foreign key and so confirmed to exist.
    const sourcePlaceId = input.sourcePlaceId ?? null;
    const columns = bottleColumns(input);
    if (
      sourcePlaceId !== null &&
      !(await placeIsVisible(this.db, ctx, sourcePlaceId))
    ) {
      throw new NotFoundError(`place ${sourcePlaceId} not found`);
    }

    await this.tx(async (tx) => {
      await tx
        .insert(cellarItems)
        .values({
          id: cellarItemId,
          cellarId: this.key,
          createdBy,
          ...columns,
          ...(createdAt === null ? {} : { createdAt, updatedAt: new Date() }),
        })
        // Belt and braces for a redelivery racing itself: the pre-check above
        // reads the activation's cache, this reads Postgres.
        .onConflictDoNothing({ target: cellarItems.id });
    });
    await this.reload();
    const row = this.requireAggregate().items.find(
      (item) => item.id === cellarItemId,
    );
    if (row === undefined) {
      // The id is taken by a bottle in another cellar.
      throw new ConflictError(
        `cellar item ${cellarItemId} is not in cellar ${this.key}`,
      );
    }
    return this.#sameBottle(row, itemId);
  }

  /**
   * WM-1: an id already here answers a retry of the same add. Holding another
   * item, it is somebody's earlier add under this id, and nothing was added.
   */
  #sameBottle(row: CellarItemRow, itemId: string): CellarItemDto {
    if (itemRefOf(row).id.toLowerCase() !== itemId.toLowerCase()) {
      throw new ConflictError(`cellar item ${row.id} holds another item`);
    }
    return toItemDto(row, null);
  }

  async updateItem(
    ctx: Ctx,
    cellarItemId: string,
    input: UpdateCellarItemInput,
  ): Promise<CellarItemDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const current = this.#requireItem(cellarItemId);
    const { id } = current;

    const patch: Partial<typeof cellarItems.$inferInsert> = freshnessColumns(
      input,
      current,
    );
    // A day of slack: the person's own day may be ahead of this clock's.
    const tomorrow = Date.now() + 86_400_000;
    if (
      patch.acquiredOn != null &&
      patch.acquiredOn !== current.acquiredOn &&
      Date.parse(patch.acquiredOn) > tomorrow
    ) {
      throw new ValidationError("acquiredOn must not be in the future");
    }
    if (input.percentageRemaining !== undefined) {
      patch.percentageRemaining = requirePercentage(input.percentageRemaining);
    }
    if (input.displayImageId !== undefined) {
      patch.displayImageId = input.displayImageId;
    }
    if (input.openAt !== undefined) {
      patch.openAt = parseInstant(input.openAt, "openAt");
      if (
        patch.openAt !== null &&
        patch.openAt.getTime() !== current.openAt?.getTime() &&
        patch.openAt.getTime() > tomorrow
      ) {
        throw new ValidationError("openAt must not be in the future");
      }
    }
    if (input.emptyAt !== undefined) {
      patch.emptyAt = parseInstant(input.emptyAt, "emptyAt");
      // XC-1: a page may still show it finished after someone put it back.
      // What was done to it since stands.
      if (patch.emptyAt === null && current.emptyAt === null) {
        throw new ConflictError(
          "It’s already back in the cellar, so nothing changed.",
        );
      }
      // Sealed again only while finishing is still what opened it.
      if (
        patch.emptyAt === null &&
        patch.openAt === null &&
        current.openAt?.getTime() !== current.emptyAt?.getTime()
      ) {
        delete patch.openAt;
      }
      // F-150 (H-103): "Put back" — un-finishing a bottle — restores the
      // level it was finished at unless the caller names one (a drop when
      // none was kept, never an empty bottle: VP-2), and either
      // way the kept level is spent.
      if (patch.emptyAt === null && current.emptyAt !== null) {
        if (input.percentageRemaining === undefined) {
          if (current.levelBeforeEmpty !== null) {
            patch.percentageRemaining = Number(current.levelBeforeEmpty);
          } else if (Number(current.percentageRemaining) === 0) {
            // W2-14: poured to 0, or finished before levels were kept.
            patch.percentageRemaining = NOT_YET_LEVEL;
          }
        }
        patch.levelBeforeEmpty = null;
      }
    }
    const destination = await this.#moveDestination(ctx, input.cellarId);
    if (destination === null) return this.#patchItem(id, patch);

    // SV-B · MC-move (L13). The row keeps its id, so `check_ins.cellar_item_id`
    // still points at it: the logs, rating and history follow the bottle. The
    // shelf is a place inside the old cellar, so it goes, unless this same
    // write names one in the new cellar (CELLAR-4: Undo puts the bottle back
    // where it was).
    await this.tx(async (tx) => {
      await tx
        .update(cellarItems)
        .set({
          location: null,
          ...patch,
          cellarId: destination,
          batchId: null,
          updatedAt: new Date(),
        })
        .where(and(eq(cellarItems.id, id), eq(cellarItems.cellarId, this.key)));
    });
    await this.reload();
    // The destination's activation has not seen this. The API tells it
    // (`bottleMovedIn`) before it answers.
    const [row] = await this.db
      .select()
      .from(cellarItems)
      .where(eq(cellarItems.id, id));
    if (row === undefined) {
      throw new NotFoundError(`cellar_item ${cellarItemId} not found`);
    }
    return toItemDto(row, null);
  }

  /**
   * DESK-3. The work is `#freshen`'s: this is not in {@link READ_METHODS}, so
   * calling it probes now, whatever was read a moment ago.
   */
  async bottleMovedIn(ctx: Ctx): Promise<void> {
    await this.#requireOwner(ctx, this.requireAggregate());
  }

  async setItemPercentage(
    ctx: Ctx,
    cellarItemId: string,
    percentageRemaining: number,
    { expected, openAt }: SetItemPercentageOptions = {},
  ): Promise<CellarItemDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const { id } = this.#requireItem(cellarItemId);
    const level = requirePercentage(percentageRemaining);
    const opened =
      openAt === undefined ? undefined : parseInstant(openAt, "openAt");
    // A day of slack, as `updateItem`.
    if (opened != null && opened.getTime() > Date.now() + 86_400_000) {
      throw new ValidationError("openAt must not be in the future");
    }
    // VC-3: the check is in the write itself, so nothing lands between them.
    const written = await this.tx((tx) =>
      tx
        .update(cellarItems)
        .set({
          percentageRemaining: level,
          batchId: null,
          ...(opened === undefined
            ? {}
            : {
                openAt:
                  opened === null
                    ? null
                    : sql`coalesce(${cellarItems.openAt}, ${opened.toISOString()}::timestamptz)`,
              }),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(cellarItems.id, id),
            eq(cellarItems.cellarId, this.key),
            ...(expected === undefined
              ? []
              : [
                  eq(cellarItems.percentageRemaining, expected),
                  isNull(cellarItems.emptyAt),
                ]),
          ),
        )
        .returning({ id: cellarItems.id }),
    );
    await this.reload();
    // Throws NotFoundError when the bottle has since been removed or moved.
    const item = this.#requireItem(id);
    if (written.length > 0) return toItemDto(item, null);
    if (item.emptyAt !== null) {
      throw new ConflictError(
        "this bottle was finished since you opened it",
        "BOTTLE_FINISHED",
      );
    }
    throw new ConflictError(
      "this bottle's level changed since you opened it",
      "LEVEL_CHANGED",
    );
  }

  /** Idempotent: an already-open item keeps its original `open_at`. */
  async openItem(ctx: Ctx, cellarItemId: string): Promise<CellarItemDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const item = this.#requireItem(cellarItemId);
    if (item.openAt !== null) return toItemDto(item, null);
    return this.#patchItem(item.id, { openAt: new Date() });
  }

  /** Idempotent, and implies open: an empty bottle was opened at some point. */
  async emptyItem(ctx: Ctx, cellarItemId: string): Promise<CellarItemDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const item = this.#requireItem(cellarItemId);
    if (item.emptyAt !== null) return toItemDto(item, null);
    const now = new Date();
    const level = Number(item.percentageRemaining);
    return this.#patchItem(item.id, {
      emptyAt: now,
      openAt: item.openAt ?? now,
      percentageRemaining: 0,
      // F-150 (H-103): keep the level it was finished at, so "Put back"
      // (`updateItem(emptyAt: null)`) restores it. A bottle finished from 0
      // keeps nothing and comes back with a drop left.
      levelBeforeEmpty: level > 0 ? level : null,
    });
  }

  /**
   * Removes the bottle and nothing else. Its logs are `CheckInActor`'s and
   * outlive it: `check_ins.cellar_item_id` is `ON DELETE SET NULL` since X02,
   * so Postgres detaches them as the row goes (D5, "logs survive the bottle").
   */
  async removeItem(ctx: Ctx, cellarItemId: string): Promise<RemovedCellarItem> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const { id } = this.#requireItem(cellarItemId);

    await this.tx(async (tx) => {
      await tx.delete(cellarItems).where(eq(cellarItems.id, id));
    });
    await this.reload();
    return { id };
  }

  /**
   * CAPTURE-15: Undo for an add of several bottles. Touched is decided in the
   * delete itself, against rows locked first, so a bottle opened or logged
   * while Undo is on its way stays. Only this cellar's rows are named: a
   * bottle moved away is `missing`, as is an id that names nothing or a
   * bottle in a cellar the caller cannot see.
   */
  async takeBackItems(
    ctx: Ctx,
    cellarItemIds: readonly string[],
  ): Promise<TakenBackItemsDto> {
    const aggregate = this.requireAggregate();
    await this.#requireOwner(ctx, aggregate);
    const ids = [
      ...new Set(
        cellarItemIds.map((id) =>
          requireUuid(id, "cellarItemIds").toLowerCase(),
        ),
      ),
    ];
    if (ids.length > IMPORT_BOTTLES_MAX) {
      throw new ValidationError(
        `at most ${IMPORT_BOTTLES_MAX} bottles a call; this one names ${ids.length}`,
      );
    }
    if (ids.length === 0) return { removed: [], kept: [], missing: [] };

    const here = and(
      eq(cellarItems.cellarId, this.key),
      inArray(cellarItems.id, ids),
    );
    const { held, gone } = await this.tx(async (tx) => {
      // The lock makes a check-in on one of these wait, or be seen below.
      const locked = await tx
        .select({ id: cellarItems.id })
        .from(cellarItems)
        .where(here)
        .orderBy(cellarItems.id)
        .for("update");
      const deleted = await tx
        .delete(cellarItems)
        .where(
          and(
            here,
            sql`${cellarItems.openAt} is null`,
            sql`${cellarItems.emptyAt} is null`,
            sql`${cellarItems.percentageRemaining} = 100`,
            sql`not exists (select 1 from ${checkIns} where ${checkIns.cellarItemId} = ${cellarItems.id})`,
          ),
        )
        .returning({ id: cellarItems.id });
      return {
        held: new Set(locked.map((row) => row.id.toLowerCase())),
        gone: new Set(deleted.map((row) => row.id.toLowerCase())),
      };
    });
    if (gone.size > 0) await this.reload();
    return {
      removed: ids.filter((id) => gone.has(id)),
      kept: ids.filter((id) => held.has(id) && !gone.has(id)),
      missing: ids.filter((id) => !held.has(id)),
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Internals                                                               */
  /* ---------------------------------------------------------------------- */

  /**
   * The four-branch rule (`packages/policy`), with the friendship read — of
   * `UserActor`'s table, fresh per turn — done by `../lib/visibility.ts`.
   * `requireVisible` / `requireAllowed` (the base class) turn a "no" into
   * `NotFound`, so absence and denial are indistinguishable.
   */
  protected override async canSee(
    ctx: Ctx,
    aggregate: CellarAggregate,
  ): Promise<boolean> {
    return canSeeCellar(
      ctx,
      await cellarVisibility(this.db, ctx, access(aggregate)),
    );
  }

  /**
   * ux-c L02: a bottle's dates, price and place are its owners' — anyone else
   * who may see the cellar reads them as `null`. The mapper for one read.
   */
  #shown(
    ctx: Ctx,
    aggregate: CellarAggregate,
  ): (dto: CellarItemDto) => CellarItemDto {
    return this.#isOwner(ctx, aggregate)
      ? (dto) => dto
      : (dto) => ({ ...dto, ...HIDDEN_FRESHNESS });
  }

  #isOwner(ctx: Ctx, aggregate: CellarAggregate): boolean {
    return (
      bypassesPolicy(ctx) || isCellarOwner(access(aggregate), ctx.viewerId)
    );
  }

  /**
   * SV-B · MC-move: the cellar `updateItem` moves a bottle to, or `null` for
   * no move (absent, `null`, or this cellar under any spelling). The viewer
   * must be able to write the destination — creator or co-owner — and one
   * they cannot write answers as absent, the bytes an id naming nothing gets,
   * so the move cannot be used to learn which cellars exist.
   */
  async #moveDestination(
    ctx: Ctx,
    cellarId: string | null | undefined,
  ): Promise<string | null> {
    if (cellarId === undefined || cellarId === null) return null;
    const destination = requireUuid(cellarId, "cellarId");
    if (destination === this.key.toLowerCase()) return null;
    const target = await loadCellarAccess(this.db, destination);
    if (
      target === null ||
      !(bypassesPolicy(ctx) || isCellarOwner(target, ctx.viewerId))
    ) {
      throw absentRow("CellarActor", destination);
    }
    return destination;
  }

  /**
   * SV-B: `cellar_items` rows can now arrive from another activation — a
   * bottle moved in from another cellar — and leave by the same route, and the
   * seed or a migration can write them with no actor at all. The aggregate is
   * loaded on activate (§2.1), so before a method body runs, `#freshen`
   * compares the cached rows' count and newest `updated_at` with Postgres' and
   * reloads on a difference: one indexed aggregate query
   * (`idx_cellar_items_cellar_id`); every write path here stamps `updated_at`.
   *
   * That query used to run on every turn, in `onActorMethodPre`, and a cellar
   * page makes several reads of one activation per request. Dapr does not tell
   * `onActorMethodPre` which method it precedes (`ActorManager.callActorMethod`,
   * `@dapr/dapr` 3.18.0), so the probe now runs from a wrapper on each
   * declared method instead (the static block below), where the name is known.
   *
   * **Staleness bound.** A method in {@link READ_METHODS} skips the probe when
   * the last one ran less than {@link PROBE_WINDOW_MS} ago, so a read can miss
   * a change made *outside this activation* for at most that long. Changes
   * this activation makes are never missed: every write reloads. Every other
   * method — every write, and any method added later, by default — probes on
   * every call, so a write never acts on rows older than its own turn.
   */
  static readonly PROBE_WINDOW_MS = 2_000;

  /** `performance.now()` at the last probe, or `null` before the first. */
  #probedAt: number | null = null;

  static {
    const prototype = CellarActor.prototype as unknown as Record<
      string,
      (this: CellarActor, ...args: unknown[]) => Promise<unknown>
    >;
    for (const name of declaredMethods(CellarActorDescriptor)) {
      const original = prototype[name];
      if (original === undefined) continue; // the registry reports it
      const isRead = READ_METHODS.has(name);
      prototype[name] = async function (this: CellarActor, ...args: unknown[]) {
        await this.#freshen(isRead);
        return original.apply(this, args);
      };
    }
  }

  async #freshen(isRead: boolean): Promise<void> {
    const aggregate = this.aggregate;
    if (aggregate === null) return;
    const now = performance.now();
    if (
      isRead &&
      this.#probedAt !== null &&
      now - this.#probedAt < CellarActor.PROBE_WINDOW_MS
    ) {
      return;
    }
    const result = await this.db.execute<{ n: number; at: number }>(sql`
      select count(*)::int as n,
             coalesce(floor(extract(epoch from max(updated_at)) * 1000), 0)::float8 as at
      from public.cellar_items where cellar_id = ${this.key}::uuid
    `);
    this.#probedAt = now;
    const fresh = result.rows[0];
    const cachedAt = aggregate.items.reduce(
      (latest, row) => Math.max(latest, row.updatedAt.getTime()),
      0,
    );
    if (
      fresh !== undefined &&
      (Number(fresh.n) !== aggregate.items.length ||
        Number(fresh.at) !== cachedAt)
    ) {
      await this.reload();
    }
  }

  /**
   * Forget the last probe, so the next read probes too. For tests that write
   * `cellar_items` behind the actor's back and read within the window.
   */
  expireFreshnessWindow(): void {
    this.#probedAt = null;
  }

  /** L10: a cellar's creator shares it with friends, never with a stranger. */
  async #requireFriends(
    creatorId: string,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) return;
    const friendIds = new Set(
      friendIdsOf(creatorId, await friendshipsOf(this.db, creatorId)),
    );
    if (ids.some((id) => !friendIds.has(id))) {
      throw new ForbiddenError("Co-owners are chosen from your friends.");
    }
  }

  /** Creator or co-owner. */
  async #requireOwner(ctx: Ctx, aggregate: CellarAggregate): Promise<void> {
    await this.requireAllowed(
      ctx,
      bypassesPolicy(ctx) || isCellarOwner(access(aggregate), ctx.viewerId),
      `cellar ${this.key} is not yours to change`,
      aggregate,
    );
  }

  /**
   * Creator only — and, like `#requireOwner`, it refuses an invisible cellar
   * as *absent* rather than as forbidden (E5b).
   *
   * `delete` used to reach this helper straight off `requireAggregate()`, so
   * the two refusals were distinguishable: a stranger's cellar answered
   * `ForbiddenError("only the cellar's creator may delete a cellar")` while an
   * id that named no row answered `NotFoundError`. That difference is an
   * existence oracle — a signed-in caller could sweep ids and learn which ones
   * are real cellars, PRIVATE ones included, without being able to see any of
   * them. `#requireOwner` has always run `#requireVisible` first for exactly
   * this reason; this is the same guard on the narrower check.
   *
   * `ForbiddenError` survives where the caller can already see the cellar
   * (PUBLIC, or FRIENDS and a friend of the creator, or a co-owner): existence
   * is not a secret there, and "you are not the creator" is the useful answer.
   */
  async #requireCreator(
    ctx: Ctx,
    aggregate: CellarAggregate,
    what: string,
  ): Promise<void> {
    await this.requireAllowed(
      ctx,
      isOwner(ctx, aggregate.cellar.createdById),
      `only the cellar's creator may ${what}`,
      aggregate,
    );
  }

  /**
   * The cached row for a client-supplied id, compared **case-insensitively**:
   * `cellar_items.id` comes back from Postgres lowercase, and Postgres itself
   * would find the row by either spelling, so an uppercase copy of a real id
   * is that row. Callers take the row's own `id` from here rather than reusing
   * the argument, so what they write and return is the canonical spelling.
   * Not `requireUuid`: a string that is not a uuid at all is simply not in
   * this cellar, and has always answered `NotFound`.
   */
  #requireItem(cellarItemId: string): CellarItemRow {
    const wanted = String(cellarItemId).toLowerCase();
    const item = this.requireAggregate().items.find((row) => row.id === wanted);
    if (item === undefined) {
      throw new NotFoundError(
        `cellar_item ${cellarItemId} is not in cellar ${this.key}`,
      );
    }
    return item;
  }

  async #patchItem(
    cellarItemId: string,
    patch: Partial<typeof cellarItems.$inferInsert>,
  ): Promise<CellarItemDto> {
    await this.tx(async (tx) => {
      await tx
        .update(cellarItems)
        // No longer as a batch left it, so its Undo leaves it alone.
        .set({ ...patch, batchId: null, updatedAt: new Date() })
        .where(eq(cellarItems.id, cellarItemId));
    });
    await this.reload();
    return toItemDto(this.#requireItem(cellarItemId), null);
  }

  /**
   * §2.1: "calls `EmbeddingActor` for the vector, then computes distances over
   * the cached items' vectors fetched via `ItemActor` or a direct read". A
   * direct read it is — `item_vectors` is `ItemActor`'s to *write*, and one
   * query beats six `ItemActor.get` round trips inside this turn.
   *
   * Items with no vector sort last rather than disappearing: a semantic sort
   * is an ordering, not a filter, and dropping an un-embedded bottle out of
   * its owner's own cellar list would look like data loss.
   */
  async #semanticallySorted(
    ctx: Ctx,
    rows: readonly CellarItemRow[],
    query: string,
  ): Promise<CellarItemDto[]> {
    const refs = rows.map(itemRefOf);
    const [distances, names] = await Promise.all([
      this.#embed(ctx, query).then((vector) =>
        vectorDistances(this.db, refs, vector),
      ),
      // G3: the old page broke distance ties by name (`ascend(distance)`, then
      // `ascend(name)`) — which matters most for the un-embedded tail, whose
      // distances are all "infinite".
      itemNames(this.db, refs),
    ]);

    return rows
      .map((row) => toItemDto(row, distances.get(itemRefOf(row).id) ?? null))
      .sort(
        (a, b) =>
          (a.distance ?? Number.POSITIVE_INFINITY) -
            (b.distance ?? Number.POSITIVE_INFINITY) || byName(names)(a, b),
      );
  }

  /**
   * The non-semantic orderings. `NAME_ASC` (G3) is the one that needs data
   * this actor does not hold: names are `ItemActor`'s columns, so they are
   * read fresh for this call (§1.3: cache only what you write) and only when
   * asked for — every other sort stays a pure re-sort of the cached rows.
   */
  async #sorted(
    rows: readonly CellarItemRow[],
    sort: CellarItemSort | null | undefined,
    viewerId: string | null,
  ): Promise<CellarItemDto[]> {
    const dtos = rows.map((row) => toItemDto(row, null));
    if (sort === "ACTIVITY_DESC") {
      // CEL-26: `dtos` is newest-added first, and the sort is stable, so
      // bottles never logged keep that order after the logged ones.
      const latest = await this.#latestCheckIns(dtos.map((dto) => dto.id));
      return dtos.sort((a, b) =>
        instantDesc(latest.get(a.id) ?? null, latest.get(b.id) ?? null),
      );
    }
    if (sort !== "NAME_ASC" && (sort == null || !(sort in KEYED_SORTS))) {
      return sorted(dtos, sort);
    }
    const refs = rows.map(itemRefOf);
    const names = await itemNames(this.db, refs);
    if (sort === "NAME_ASC") return dtos.sort(byName(names));
    // F-79: maker, style, rating — read fresh, as names are (§1.3).
    const keyed = KEYED_SORTS[sort as KeyedSort];
    const keys = await itemSortKeys(this.db, refs, keyed, viewerId);
    return dtos.sort(byKey(keys, keyed.descending, byName(names)));
  }

  /**
   * CEL-26: bottle id -> its latest check-in (ISO), for `ACTIVITY_DESC`.
   * Bottles never logged are absent. Read per call, like `#checkInsFor`.
   */
  async #latestCheckIns(
    cellarItemIds: readonly string[],
  ): Promise<Map<string, string>> {
    const latest = new Map<string, string>();
    if (cellarItemIds.length === 0) return latest;
    const rows = await this.db
      .select({
        cellarItemId: checkIns.cellarItemId,
        at: sql<string>`max(${checkIns.createdAt})`.mapWith(String),
      })
      .from(checkIns)
      .where(inArray(checkIns.cellarItemId, [...cellarItemIds]))
      .groupBy(checkIns.cellarItemId);
    for (const row of rows) {
      if (row.cellarItemId !== null) {
        latest.set(row.cellarItemId, new Date(row.at).toISOString());
      }
    }
    return latest;
  }

  /**
   * The logs poured from these bottles, newest first. Read per call: since
   * X02 `CheckInActor` writes `check_ins`, so a cached copy here would go
   * stale the moment somebody logged a glass.
   */
  async #checkInsFor(
    cellarItemIds: readonly string[],
  ): Promise<readonly BottleCheckInRow[]> {
    if (cellarItemIds.length === 0) return [];
    const rows = await this.db
      .select({
        id: checkIns.id,
        userId: checkIns.userId,
        cellarItemId: checkIns.cellarItemId,
        createdAt: checkIns.createdAt,
        updatedAt: checkIns.updatedAt,
      })
      .from(checkIns)
      .where(inArray(checkIns.cellarItemId, [...cellarItemIds]))
      .orderBy(sql`${checkIns.createdAt} desc, ${checkIns.id} desc`);
    return rows.flatMap((row) =>
      row.cellarItemId === null
        ? []
        : [{ ...row, cellarItemId: row.cellarItemId }],
    );
  }

  /**
   * H5-186: a place the caller names must be one they may see; an unknown id
   * and somebody else's unshared place are both NotFound (as check-ins do).
   */
  async #requirePlace(ctx: Ctx, placeId: string): Promise<string> {
    const id = requireUuid(placeId, "placeId");
    if (!(await placeIsVisible(this.db, ctx, id))) {
      throw new NotFoundError(`place ${id} not found`);
    }
    return id;
  }

  /**
   * The DTO as `ctx` may read it: a cellar shared with somebody who may not
   * see its owner's unshared place reads as having none (H5-186), and so does
   * a public one to anybody but its owners and the creator's friends: the
   * place can be a home address (qa2 L18).
   */
  async #visibleDto(ctx: Ctx, aggregate: CellarAggregate): Promise<CellarDto> {
    const { placeId } = aggregate.cellar;
    const visible =
      placeId !== null &&
      (await this.#maySeePlace(ctx, aggregate)) &&
      (await placeIsVisible(this.db, ctx, placeId))
        ? placeId
        : null;
    return this.#toDto(aggregate, visible);
  }

  async #maySeePlace(ctx: Ctx, aggregate: CellarAggregate): Promise<boolean> {
    const target = access(aggregate);
    if (bypassesPolicy(ctx) || isCellarOwner(target, ctx.viewerId)) return true;
    return (await cellarVisibility(this.db, ctx, target))
      .viewerIsFriendOfCreator;
  }

  #toDto(
    aggregate: CellarAggregate,
    placeId: string | null = aggregate.cellar.placeId,
  ): CellarDto {
    const itemCounts = activeCounts(aggregate.items);
    const open = aggregate.items.filter(isOpenRow);
    return {
      id: aggregate.cellar.id,
      name: aggregate.cellar.name,
      privacy: aggregate.cellar.privacy,
      createdById: aggregate.cellar.createdById,
      coOwnerIds: aggregate.coOwnerIds,
      // CEL-18: what the shelf header says ("27", not 27 + 2 finished).
      itemCount: itemCounts.total,
      itemCounts,
      finishedCount: aggregate.items.filter((row) => row.emptyAt !== null)
        .length,
      // H5-181: the dashboard's `openCount`, by the same predicate.
      openCount: open.length,
      openCounts: activeCounts(open),
      placeId,
      createdAt: requiredIso(aggregate.cellar.createdAt),
      updatedAt: requiredIso(aggregate.cellar.updatedAt),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Pure helpers                                                                */
/* -------------------------------------------------------------------------- */

/**
 * A `cellar_items` row as the API sees it. Exported for the one other reader
 * of whole bottle rows, `CellarsCollectionActor.openBottles` (Home's Continue
 * shelf), so both shape a bottle the same way.
 */
export const cellarItemDtoFrom = (row: CellarItemRow): CellarItemDto =>
  toItemDto(row, null);

export const toItemDto = (
  row: CellarItemRow,
  distance: number | null,
): CellarItemDto => ({
  id: row.id,
  cellarId: row.cellarId,
  createdBy: row.createdBy,
  item: itemRefOf(row),
  openAt: iso(row.openAt),
  emptyAt: iso(row.emptyAt),
  // `numeric` with `mode: 'number'`, so Drizzle has already parsed it — the
  // `Number(...)` is for the day someone flips that mode back.
  percentageRemaining: Number(row.percentageRemaining),
  displayImageId: row.displayImageId,
  sourceType: sourceTypeOf(row.sourceType),
  sourcePlaceId: row.sourcePlaceId,
  sourceMenuItemId: row.sourceMenuItemId,
  distance,
  createdAt: requiredIso(row.createdAt),
  updatedAt: requiredIso(row.updatedAt),
  packagedOn: row.packagedOn,
  acquiredOn: row.acquiredOn,
  drinkFrom: row.drinkFrom,
  drinkUntil: row.drinkUntil,
  priceAmount: row.priceAmount === null ? null : Number(row.priceAmount),
  priceCurrency: row.priceCurrency,
  location: row.location,
  levelBeforeEmpty:
    row.levelBeforeEmpty === null ? null : Number(row.levelBeforeEmpty),
});

/**
 * Each item's style fields and vintage year, the shelf-life table's keys
 * (ux-c M3), read fresh like `itemNames`: the item tables are `ItemActor`'s
 * to write, so this actor may not cache them (§1.3). One `select` per type
 * present.
 */
const itemStyles = async (
  db: DbOrTx,
  refs: readonly ItemRef[],
): Promise<
  Map<string, { fields: StyleFields; vintageYear: number | null }>
> => {
  const ids = (type: ItemType) => [
    ...new Set(refs.filter((ref) => ref.type === type).map((ref) => ref.id)),
  ];
  const out = new Map<
    string,
    { fields: StyleFields; vintageYear: number | null }
  >();
  const yearOf = (date: string | null): number | null =>
    date === null ? null : Number(date.slice(0, 4));
  const reads: Promise<void>[] = [];
  const read = <R>(
    type: ItemType,
    query: (wanted: string[]) => Promise<R[]>,
    shape: (
      row: R,
    ) => [string, { fields: StyleFields; vintageYear: number | null }],
  ) => {
    const wanted = ids(type);
    if (wanted.length === 0) return;
    reads.push(
      query(wanted).then((rows) => {
        for (const row of rows) out.set(...shape(row));
      }),
    );
  };
  const { WINE, BEER, SPIRIT, SAKE, TEA, COFFEE } = ITEM_TABLES;
  read(
    "WINE",
    (w) =>
      db
        .select({ id: WINE.id, style: WINE.style, vintage: WINE.vintage })
        .from(WINE)
        .where(inArray(WINE.id, w)),
    (r) => [
      r.id,
      { fields: { style: r.style }, vintageYear: yearOf(r.vintage) },
    ],
  );
  read(
    "BEER",
    (w) =>
      db
        .select({ id: BEER.id, style: BEER.style })
        .from(BEER)
        .where(inArray(BEER.id, w)),
    (r) => [r.id, { fields: { style: r.style }, vintageYear: null }],
  );
  read(
    "SPIRIT",
    (w) =>
      db
        .select({ id: SPIRIT.id, style: SPIRIT.type })
        .from(SPIRIT)
        .where(inArray(SPIRIT.id, w)),
    (r) => [r.id, { fields: { style: r.style }, vintageYear: null }],
  );
  read(
    "SAKE",
    (w) =>
      db
        .select({ id: SAKE.id, style: SAKE.category, vintage: SAKE.vintage })
        .from(SAKE)
        .where(inArray(SAKE.id, w)),
    (r) => [r.id, { fields: { style: r.style }, vintageYear: r.vintage }],
  );
  read(
    "TEA",
    (w) =>
      db
        .select({ id: TEA.id, style: TEA.category, form: TEA.form })
        .from(TEA)
        .where(inArray(TEA.id, w)),
    (r) => [
      r.id,
      { fields: { style: r.style, form: r.form }, vintageYear: null },
    ],
  );
  read(
    "COFFEE",
    (w) =>
      db.select({ id: COFFEE.id }).from(COFFEE).where(inArray(COFFEE.id, w)),
    (r) => [r.id, { fields: { style: null }, vintageYear: null }],
  );
  await Promise.all(reads);
  return out;
};

const toCheckInDto = (row: BottleCheckInRow): CheckInDto => ({
  id: row.id,
  userId: row.userId,
  cellarItemId: row.cellarItemId,
  createdAt: requiredIso(row.createdAt),
  updatedAt: requiredIso(row.updatedAt),
});

/**
 * G1: non-empty bottles per type — the old card's
 * `items_aggregate(where: {empty_at: {_is_null: true}})` with one
 * `count(columns: [<type>_id])` per type. Bottles, not distinct items.
 */
const activeCounts = (rows: readonly CellarItemRow[]): ItemTypeCountsDto => {
  const byType = Object.fromEntries(
    ITEM_TYPES.map((type) => [type, 0]),
  ) as Record<ItemType, number>;
  let total = 0;
  for (const row of rows) {
    if (row.emptyAt !== null) continue;
    byType[itemRefOf(row).type] += 1;
    total += 1;
  }
  return { total, byType };
};

/**
 * G2's two filters. An unknown type or status is a `ValidationError` rather
 * than an empty page: the API's enums make one unreachable from GraphQL, so
 * only a malformed direct call can send it, and silence would hide the bug.
 */
const filtered = (
  rows: readonly CellarItemRow[],
  types: readonly ItemType[] | null | undefined,
  status: CellarItemStatus | null | undefined,
): readonly CellarItemRow[] => {
  const wanted =
    types === null || types === undefined || types.length === 0
      ? null
      : new Set(
          types.map((type) => {
            if (typeof type !== "string" || !isItemType(type)) {
              throw new ValidationError(`not an item type: ${String(type)}`);
            }
            return type;
          }),
        );
  const state = status ?? "ACTIVE";
  if (
    state !== "ACTIVE" &&
    state !== "EMPTY" &&
    state !== "ALL" &&
    state !== "OPEN"
  ) {
    throw new ValidationError(`not a cellar item status: ${String(state)}`);
  }
  const inState = (row: CellarItemRow): boolean => {
    switch (state) {
      case "ALL":
        return true;
      case "ACTIVE":
        return row.emptyAt === null;
      case "EMPTY":
        return row.emptyAt !== null;
      case "OPEN":
        return isOpenRow(row);
    }
  };
  return rows.filter(
    (row) =>
      (wanted === null || wanted.has(itemRefOf(row).type)) && inState(row),
  );
};

/**
 * G3: case-insensitive by name, then by row id so equal names (two bottles of
 * one wine) keep a stable order across pages. An item whose row vanished
 * between the cellar load and this read has no name and sorts last.
 */
export const byName =
  (names: ReadonlyMap<string, string>) =>
  (a: CellarItemDto, b: CellarItemDto): number => {
    const left = names.get(a.item.id);
    const right = names.get(b.item.id);
    if (left === undefined || right === undefined) {
      if (left !== right) return left === undefined ? 1 : -1;
    } else {
      const byText = left.localeCompare(right, "en", { sensitivity: "base" });
      if (byText !== 0) return byText;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };

/** F-79: the sorts keyed on item data this actor does not hold. */
export type KeyedSort = "MAKER_ASC" | "STYLE_ASC" | "RATING_DESC";
type SortKeySpec = {
  readonly key: "maker" | "style" | "rating";
  readonly descending: boolean;
};
export const KEYED_SORTS: Record<KeyedSort, SortKeySpec> = {
  MAKER_ASC: { key: "maker", descending: false },
  STYLE_ASC: { key: "style", descending: false },
  RATING_DESC: { key: "rating", descending: true },
};

/** The item table and its card-descriptor column, per type (`STYLE_ASC`). */
export const STYLE_COLUMN: Record<ItemType, string> = {
  WINE: "variety",
  BEER: "style",
  SPIRIT: "style",
  COFFEE: "roast_level",
  SAKE: "category",
  TEA: "category",
};

/**
 * Item id -> sort key: the primary brand's name (else the earliest linked),
 * the descriptor column, or the viewer's latest score. Items with none are
 * absent from the map. One query per item type present.
 */
const itemSortKeys = async (
  db: DbOrTx,
  refs: readonly ItemRef[],
  spec: SortKeySpec,
  viewerId: string | null,
): Promise<Map<string, string | number>> => {
  const keys = new Map<string, string | number>();
  if (spec.key === "rating" && viewerId === null) return keys;
  const byType = new Map<ItemType, Set<string>>();
  for (const ref of refs) {
    byType.set(ref.type, (byType.get(ref.type) ?? new Set()).add(ref.id));
  }
  await Promise.all(
    [...byType.entries()].map(async ([type, idSet]) => {
      const ids = sql.join(
        [...idSet].map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      const brandOf = ARCS.itemBrands.column(type, "ib");
      const reviewOf = ARCS.itemReviews.column(type, "r");
      const style = sql.identifier(STYLE_COLUMN[type]);
      const query =
        spec.key === "maker"
          ? sql`
              select distinct on (${brandOf}) ${brandOf}::text as id, b.name as key
              from public.item_brands ib join public.brands b on b.id = ib.brand_id
              where ${brandOf} in (${ids})
              order by ${brandOf}, ib.is_primary desc nulls last, ib.created_at, b.name`
          : spec.key === "style"
            ? sql`
              select t.id::text as id, t.${style}::text as key
              from ${ITEM_TABLES[type]} t
              where t.id in (${ids}) and t.${style} is not null`
            : sql`
              select distinct on (${reviewOf}) ${reviewOf}::text as id, r.score as key
              from public.item_reviews r
              where r.user_id = ${viewerId}::uuid and ${reviewOf} in (${ids})
              order by ${reviewOf}, r.updated_at desc`;
      const { rows } = await db.execute<{ id: string; key: string | number }>(
        query,
      );
      for (const row of rows) keys.set(row.id, row.key);
    }),
  );
  return keys;
};

/** By key (missing last), then `tie` — `byName`, which ends on the row id. */
export const byKey =
  (
    keys: ReadonlyMap<string, string | number>,
    descending: boolean,
    tie: (a: CellarItemDto, b: CellarItemDto) => number,
  ) =>
  (a: CellarItemDto, b: CellarItemDto): number => {
    const left = keys.get(a.item.id);
    const right = keys.get(b.item.id);
    if (left === undefined || right === undefined) {
      if (left !== right) return left === undefined ? 1 : -1;
      return tie(a, b);
    }
    const order =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right), "en", {
            sensitivity: "base",
          });
    return (descending ? -order : order) || tie(a, b);
  };

/** `loadAggregate` already returns newest-first, which is `ADDED_DESC`. */
export const sorted = (
  items: readonly CellarItemDto[],
  sort: CellarItemSort | null | undefined,
): CellarItemDto[] => {
  const copy = [...items];
  switch (sort ?? "ADDED_DESC") {
    case "ADDED_DESC":
      return copy;
    case "ADDED_ASC":
      return copy.reverse();
    case "PERCENTAGE_ASC":
      return copy.sort((a, b) => a.percentageRemaining - b.percentageRemaining);
    case "PERCENTAGE_DESC":
      return copy.sort((a, b) => b.percentageRemaining - a.percentageRemaining);
    case "OPEN_FIRST":
      // Open (and not finished) first, then unopened, then empty; newest
      // first inside each group, which `copy` already is.
      return copy.sort((a, b) => openRank(a) - openRank(b));
    case "OPENED_DESC":
      // Open bottles, most recently opened first (one opened by its level
      // alone has no `openAt` and sorts after those that have one), then the
      // rest as OPEN_FIRST has them.
      return copy.sort(
        (a, b) =>
          openRank(a) - openRank(b) ||
          (openRank(a) === 0 ? instantDesc(a.openAt, b.openAt) : 0),
      );
    case "FINISHED_DESC":
      // Finished bottles, most recently finished first, then the rest newest
      // first — the diary's order.
      return copy.sort(finishedDesc);
    case "NAME_ASC":
    case "MAKER_ASC":
    case "STYLE_ASC":
    case "RATING_DESC":
    case "ACTIVITY_DESC":
      // Need item data, which `#sorted` reads before it gets here; reaching
      // this arm means a caller skipped that, so say so rather than guess.
      throw new Error(`${sort} is sorted by CellarActor#sorted, not here`);
  }
};

const openRank = (item: CellarItemDto): number => {
  if (item.emptyAt !== null) return 2;
  return item.openAt === null ? 1 : 0;
};

/** Newest instant first; a missing one after any present one. Stable on ties. */
export const instantDesc = (a: string | null, b: string | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return Date.parse(b) - Date.parse(a);
};

/** FINISHED_DESC: finished first, the latest finish first; stable on ties. */
export const finishedDesc = (a: CellarItemDto, b: CellarItemDto): number =>
  Number(a.emptyAt === null) - Number(b.emptyAt === null) ||
  instantDesc(a.emptyAt, b.emptyAt);

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * X04's "open": not finished, and opened — by `openAt`, or by a level already
 * below full, which the API allows without one. The client's `bottleState`
 * reads a bottle the same way.
 */
const isOpenRow = (row: CellarItemRow): boolean =>
  row.emptyAt === null &&
  (row.openAt !== null || Number(row.percentageRemaining) < 100);

const isOpenDto = (dto: CellarItemDto): boolean =>
  dto.emptyAt === null &&
  (dto.openAt !== null || dto.percentageRemaining < 100);

/** Rows as `narrowCandidates` takes them. */
export const candidatesOf = (
  rows: readonly CellarItemRow[],
  /** The phrase, for a viewer who may read where a bottle lives; else null. */
  ownersPhrase: string | null,
) =>
  rows.map((row) => ({
    value: row,
    itemId: itemRefOf(row).id,
    id: row.id,
    located:
      ownersPhrase !== null &&
      row.location !== null &&
      holdsWords(row.location, ownersPhrase),
  }));

/** A bottle in a list, and how it answered a search (null without one). */
type Matched = {
  readonly dto: CellarItemDto;
  readonly match: CellarItemGroupDto["match"];
};

/**
 * X04's ×N over an ordered list (`groupInOrder`). Identical means one catalog
 * item *and* the same side of finished: under "All" a finished bottle is its
 * own card, never one of a "×3" whose lead is still on the shelf — the card
 * links to its lead only, so a folded-in finished bottle could not be reached
 * from the grid, and the "×3" would count bottles that are gone.
 */
export const toGroups = (
  ordered: readonly Matched[],
  group: boolean,
): CellarItemGroupDto[] =>
  groupInOrder(
    ordered,
    (entry) =>
      `${entry.dto.item.type}:${entry.dto.item.id}:${
        entry.dto.emptyAt === null ? "here" : "finished"
      }`,
    group,
  ).map(({ lead, members }) => ({
    lead: lead.dto,
    bottles: members.map((member) => member.dto),
    bottleIds: members.map((member) => member.dto.id),
    count: members.length,
    openCount: members.filter((member) => isOpenDto(member.dto)).length,
    match: lead.match,
  }));

/** The diary's "your log" for one bottle: newest first in, a summary out. */
const summariseLogs = (
  rows: readonly {
    readonly createdAt: Date;
    readonly score: number | null;
    readonly note: string | null;
  }[],
): BottleLogSummaryDto => {
  const newest = rows[0];
  const oldest = rows.at(-1);
  const scored = rows.find((row) => row.score !== null);
  const noted = rows.find((row) => row.note !== null && row.note.trim() !== "");
  return {
    count: rows.length,
    firstAt: oldest === undefined ? null : oldest.createdAt.toISOString(),
    lastAt: newest === undefined ? null : newest.createdAt.toISOString(),
    lastScore: scored?.score ?? null,
    lastNote: noted?.note?.trim() ?? null,
  };
};

/** One person's deleted cellars past their Undo: gone, with no sweeper. */
const purgeExpiredTrash = async (db: DbOrTx, creatorId: string) => {
  await db
    .delete(cellarTrash)
    .where(
      and(
        eq(cellarTrash.createdById, creatorId),
        lt(
          cellarTrash.deletedAt,
          new Date(Date.now() - CELLAR_RESTORE_WINDOW_MS),
        ),
      ),
    );
};

const requireName = (name: string): string => {
  const trimmed = name.trim();
  if (trimmed === "") throw new ValidationError("a cellar needs a name");
  if (trimmed.length > 200) {
    throw new ValidationError("a cellar's name must be 200 characters or less");
  }
  return trimmed;
};

const requirePercentage = (value: number): number => {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new ValidationError(
      `percentageRemaining must be between 0 and 100, got ${value}`,
    );
  }
  return value;
};

const parseInstant = (
  value: string | null | undefined,
  what: string,
): Date | null => {
  if (value === null || value === undefined) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`${what} must be an ISO-8601 instant`);
  }
  return parsed;
};

/* ux-c L02: a bottle's own dates, price and place ------------------------- */

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/** A `yyyy-mm-dd` that names a real day, or null; anything else refuses. */
const parseCalendarDate = (
  value: string | null | undefined,
  what: string,
): string | null => {
  if (value === null || value === undefined) return null;
  const m = CALENDAR_DATE.exec(String(value));
  const day =
    m === null
      ? null
      : new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (m === null || day === null || day.toISOString().slice(0, 10) !== value) {
    throw new ValidationError(`${what} must be a calendar date, yyyy-mm-dd`);
  }
  return value;
};

/**
 * The freshness half of a write, validated, as columns. Fields left out are
 * left out (a patch leaves them alone). `current` is the stored row on an
 * update, so a one-sided change is still checked against the other end.
 */
const freshnessColumns = (
  input: BottleFreshnessInput,
  current: Pick<
    CellarItemRow,
    "drinkFrom" | "drinkUntil" | "priceAmount" | "priceCurrency"
  > | null,
): Partial<typeof cellarItems.$inferInsert> => {
  const out: Partial<typeof cellarItems.$inferInsert> = {};
  if (input.packagedOn !== undefined) {
    out.packagedOn = parseCalendarDate(input.packagedOn, "packagedOn");
  }
  if (input.acquiredOn !== undefined) {
    out.acquiredOn = parseCalendarDate(input.acquiredOn, "acquiredOn");
  }
  if (input.drinkFrom !== undefined) {
    out.drinkFrom = parseCalendarDate(input.drinkFrom, "drinkFrom");
  }
  if (input.drinkUntil !== undefined) {
    out.drinkUntil = parseCalendarDate(input.drinkUntil, "drinkUntil");
  }
  const from =
    out.drinkFrom !== undefined ? out.drinkFrom : (current?.drinkFrom ?? null);
  const until =
    out.drinkUntil !== undefined
      ? out.drinkUntil
      : (current?.drinkUntil ?? null);
  if (from !== null && until !== null && from > until) {
    throw new ValidationError("drinkFrom must not be after drinkUntil");
  }

  if (input.priceAmount !== undefined) {
    const amount = input.priceAmount;
    if (
      amount !== null &&
      (!Number.isFinite(amount) || amount < 0 || amount > BOTTLE_PRICE_MAX)
    ) {
      throw new ValidationError(
        `priceAmount must be between 0 and ${BOTTLE_PRICE_MAX}`,
      );
    }
    out.priceAmount = amount === null ? null : Math.round(amount * 100) / 100;
    // Clearing the amount clears its currency: the pair is set together.
    if (amount === null) out.priceCurrency = null;
  }
  if (input.priceCurrency !== undefined && input.priceCurrency !== null) {
    const code = String(input.priceCurrency).trim().toUpperCase();
    if (code !== current?.priceCurrency && !CURRENCIES.has(code)) {
      throw new ValidationError(
        "priceCurrency must be a three-letter ISO 4217 code",
      );
    }
    out.priceCurrency = code;
  } else if (input.priceCurrency === null) {
    out.priceCurrency = null;
  }
  const amount =
    out.priceAmount !== undefined
      ? out.priceAmount
      : (current?.priceAmount ?? null);
  const currency =
    out.priceCurrency !== undefined
      ? out.priceCurrency
      : (current?.priceCurrency ?? null);
  if ((amount === null) !== (currency === null)) {
    throw new ValidationError(
      "priceAmount and priceCurrency are set together, or not at all",
    );
  }

  if (input.location !== undefined) {
    const place = input.location === null ? "" : String(input.location).trim();
    if (place.length > BOTTLE_LOCATION_MAX) {
      throw new ValidationError(
        `location must be at most ${BOTTLE_LOCATION_MAX} characters`,
      );
    }
    out.location = place === "" ? null : place;
  }
  return out;
};

/**
 * What a new bottle's own fields write, checked: `addItem`'s and a batch's.
 * Exported so a batch can refuse bad input before it starts.
 */
export const bottleColumns = (
  input: Omit<AddCellarItemInput, "cellarItemId" | "createdBy">,
) => ({
  ...ITEMS.values({
    type: input.item.type,
    id: requireUuid(input.item.id, "item.id"),
  }),
  percentageRemaining:
    input.percentageRemaining === undefined
      ? 100
      : requirePercentage(input.percentageRemaining),
  displayImageId: input.displayImageId ?? null,
  openAt: parseInstant(input.openAt, "openAt"),
  emptyAt: parseInstant(input.emptyAt, "emptyAt"),
  sourceType: input.sourceType ?? null,
  sourcePlaceId: input.sourcePlaceId ?? null,
  sourceMenuItemId: input.sourceMenuItemId ?? null,
  ...freshnessColumns(input, null),
});

/** A bottle's spot as it is stored: trimmed, null when blank, or refused. */
export const bottleLocation = (location: string | null): string | null =>
  freshnessColumns({ location }, null).location ?? null;

/* Batches ----------------------------------------------------------------- */

/** A bottle as a batch call finds it, locked. */
type BatchRow = {
  readonly cellarId: string;
  readonly batchId: string | null;
  readonly finished: boolean;
  /** As Postgres prints it (`WriteStamp`). */
  readonly updatedAt: string;
  /** `updated_at` is the stamp the call named; compared in SQL. */
  readonly stampHolds: boolean;
  /**
   * `updated_at` has moved on from that stamp, but only by a later batch that
   * found it there and was undone. False unless the call names its batch.
   */
  readonly handedBack: boolean;
  /**
   * A check-in names it that was made or edited after that stamp, or at all
   * where the call names no `restore`: the batch made the bottle.
   */
  readonly loggedSince: boolean;
  /** It is exactly what `restore` says. False where the call names none. */
  readonly restored: boolean;
};

/** Refuses a page too big for one turn, and gives each id once, lowercase. */
const requireBatchPage = <T extends { readonly cellarItemId: string }>(
  bottles: readonly T[],
): T[] => {
  if (bottles.length > BATCH_PAGE_BOTTLES) {
    throw new ValidationError(
      `at most ${BATCH_PAGE_BOTTLES} bottles a page; this one has ${bottles.length}`,
    );
  }
  const byId = new Map<string, T>();
  for (const bottle of bottles) {
    const cellarItemId = requireUuid(
      bottle.cellarItemId,
      "cellarItemId",
    ).toLowerCase();
    byId.set(cellarItemId, { ...bottle, cellarItemId });
  }
  return [...byId.values()];
};

/** Wherever they are: a bottle that has left this cellar is answered for too. */
const lockBatchRows = async (
  tx: DbOrTx,
  bottles: readonly {
    readonly cellarItemId: string;
    readonly stamp?: string;
    readonly restore?: BottleBefore | null;
  }[],
  undoing?: string,
): Promise<ReadonlyMap<string, BatchRow>> => {
  const asked = bottles.map(({ cellarItemId, stamp, restore }) => ({
    id: cellarItemId,
    stamp: stamp ?? null,
    restore: restore ?? null,
  }));
  // `batch_entries` has no index on the bottle, so the batches are read once
  // for the page, and only when a bottle needs it.
  const handedBack =
    undoing === undefined
      ? sql`false`
      : sql`coalesce(
             c.batch_id = ${undoing}::uuid
             and c.updated_at <> a.stamp
             and (c.id, a.stamp) in (
               select e.subject_id, (e.before ->> 'stamp')::timestamptz
               from public.batch_entries e
               where e.kind = 'BOTTLE'
                 and (e.before ->> 'batchId')::uuid = ${undoing}::uuid
             ),
             false
           )`;
  const { rows } = await tx.execute<BatchRow & { id: string }>(sql`
    select c.id,
           c.cellar_id as "cellarId",
           c.batch_id as "batchId",
           c.empty_at is not null as "finished",
           c.updated_at::text as "updatedAt",
           coalesce(c.updated_at = a.stamp, false) as "stampHolds",
           ${handedBack} as "handedBack",
           exists (
             select 1 from public.check_ins k
             where k.cellar_item_id = c.id
               and (a.restore is null
                    or greatest(k.created_at, k.updated_at) > a.stamp)
           ) as "loggedSince",
           coalesce(
             c.cellar_id = (a.restore ->> 'cellarId')::uuid
             and c.location is not distinct from (a.restore ->> 'location')
             and c.percentage_remaining =
               (a.restore ->> 'percentageRemaining')::numeric
             and c.open_at is not distinct from
               (a.restore ->> 'openAt')::timestamptz
             and c.empty_at is not distinct from
               (a.restore ->> 'emptyAt')::timestamptz
             and c.level_before_empty is not distinct from
               (a.restore ->> 'levelBeforeEmpty')::numeric,
             false
           ) as "restored"
    from jsonb_to_recordset(${JSON.stringify(asked)}::jsonb)
      as a(id uuid, stamp timestamptz, restore jsonb)
    join public.cellar_items c on c.id = a.id
    order by c.id
    for update of c
  `);
  return new Map(rows.map(({ id, ...row }) => [id, row]));
};

const done = (
  cellarItemId: string,
  afterStamp: string | null,
): BatchBottleResult => ({
  cellarItemId,
  status: "DONE",
  code: null,
  afterStamp,
});
const undone = (
  cellarItemId: string,
  afterStamp: string | null,
): BatchBottleResult => ({
  ...done(cellarItemId, afterStamp),
  status: "UNDONE",
});
const refused = (
  cellarItemId: string,
  code: BatchEntryCode,
): BatchBottleResult => ({
  cellarItemId,
  status: "FAILED",
  code,
  afterStamp: null,
});
const stayed = (
  cellarItemId: string,
  code: BatchEntryCode,
): BatchBottleResult => ({ ...refused(cellarItemId, code), status: "STAYED" });

/** `stays`: why Undo leaves it. `already`: a first delivery did it. */
type UndoVerdict = {
  readonly stays?: BatchEntryCode;
  readonly already?: true;
};

const undoVerdict = async ({
  row,
  restore,
  batchId,
  here,
  writable,
}: {
  readonly row: BatchRow | undefined;
  readonly restore: BottleBefore | null;
  readonly batchId: string;
  readonly here: string;
  readonly writable: (cellarId: string) => Promise<boolean>;
}): Promise<UndoVerdict> => {
  if (row === undefined) {
    return restore === null ? { already: true } : { stays: "NOT_FOUND" };
  }
  if (!(await writable(row.cellarId))) return { stays: "NOT_FOUND" };
  // Not where a later batch made it so: undoing that one changes it again.
  if (
    row.restored &&
    (row.batchId === null || row.batchId === (restore?.batchId ?? null))
  ) {
    return { already: true };
  }
  if (
    row.cellarId !== here ||
    row.batchId !== batchId ||
    !(row.stampHolds || row.handedBack) ||
    row.loggedSince
  ) {
    return { stays: "CHANGED" };
  }
  // Deleted, or no longer theirs: the same answer, as everywhere (B3, B13).
  if (restore !== null && !(await writable(restore.cellarId))) {
    return { stays: "CELLAR_GONE" };
  }
  return {};
};

const HIDDEN_FRESHNESS: BottleFreshness = {
  packagedOn: null,
  acquiredOn: null,
  drinkFrom: null,
  drinkUntil: null,
  priceAmount: null,
  priceCurrency: null,
  location: null,
};

/**
 * The creator is an owner already, by `created_by_id`; a `cellar_owners` row
 * for them would be a second, redundant source of truth for the same fact.
 *
 * `requireUuid` lowercases, so the creator filter, the dedupe and `update`'s
 * set diff against the cached (lowercase) owners all compare one spelling —
 * an upper-cased creator id used to survive the filter and be inserted as a
 * co-owner of their own cellar, and an upper-cased existing co-owner read as
 * "added" and hit `cellar_owners`' primary key.
 */
const normaliseOwners = (
  ids: readonly string[],
  creatorId: string,
): string[] => [
  ...new Set(
    ids
      .map((id) => requireUuid(id, "coOwnerIds[]"))
      .filter((id) => id !== creatorId),
  ),
];
