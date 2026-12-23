/**
 * The cellar aggregate's GraphQL surface — B1 (migration plan §2.1, §8.3).
 *
 * Every field here is one `CellarActor` call. There is no database in this
 * process and no `where` DSL in this schema: `Query.cellar` names an actor id,
 * and each mutation is an imperative command (§8.3, "no `insert_`, `update_`,
 * `delete_` prefixes, no `_by_pk`, no `_aggregate`") that maps onto exactly one
 * method of `CellarActorInterface`.
 *
 * Three shapes are worth pointing at:
 *
 * - **`CellarItem.item` is the `Item` interface, resolved by id.** The resolver
 *   returns `itemActorId(cellarItem.item)` and `plugin-dataloader` batches the
 *   page's ids into parallel `ItemActor.get` calls (§1.5) — the six-column
 *   polymorphic foreign key never surfaces, here or in the DTO.
 * - **`Cellar.items` and `Cellar.checkIns` are connections on the *object*,
 *   not root fields.** §1.5: "Child lists are paged from the owner:
 *   `CellarActor.items(ctx, page)`." There is no `checkIns` root field; the
 *   item-scoped one belongs to `CheckInsCollectionActor` in C3.
 * - **`bulkCheckIn` returns a connection, not a list.** `schema.test.ts`
 *   refuses any composite list that is not a connection's `edges` (§1.5), and
 *   a mutation payload is not exempt from "there is no unbounded read".
 *
 * Visibility is decided in the actor and nowhere near here (§1.6). A cellar
 * the viewer may not see comes back as `NotFoundError` on the result union,
 * which is the same answer as a cellar that does not exist — deliberately.
 */
import { randomUUID } from "node:crypto";
import type {
  AddCellarItemInput as AddCellarItemInputType,
  BottleSearchHit,
  CellarDashboardDto,
  CellarDto,
  CellarItemDto,
  CellarItemGroupDto,
  CellarItemSource,
  CellarSearchMeaning,
  CheckInDto,
  CollectionStatsDto,
  CreateCellarInput as CreateCellarInputType,
  DeletedCellar,
  DrinkSoonDto,
  DrinkWindow,
  ItemRef,
  ItemReviewDto,
  ItemType,
  ItemTypeCountsDto,
  LeftCellar,
  LoggedDrinkDto,
  PermissionType,
  RemovedCellarItem,
  UpdateCellarInput as UpdateCellarInputType,
  UpdateCellarItemInput as UpdateCellarItemInputType,
  ViewerItemGroupDto,
} from "@cellar-assistant/contracts";
import {
  BOTTLE_SEARCH_RESULT_CAP,
  CELLAR_ALMOST_EMPTY_AT,
  CELLAR_ITEM_SORTS,
  CELLAR_ITEM_SOURCES,
  CELLAR_ITEM_STATUSES,
  CELLAR_LOG_MONTHS,
  CELLAR_RECENT_DAYS,
  CELLAR_SEARCH_MATCHES,
  CELLAR_SEARCH_MEANINGS,
  CellarActorDescriptor,
  CellarsCollectionActorDescriptor,
  CheckInActorDescriptor,
  cellarsSectionActorId,
  compareDrinkSoon,
  ForbiddenError,
  ItemActorDescriptor,
  itemActorId,
  offsetPage,
  pageArgs,
  viewerCollectionActorId,
} from "@cellar-assistant/contracts";
import DataLoader from "dataloader";
import type { ApiContext } from "../context.ts";
import { emit } from "../telemetry.ts";
import { builder } from "./builder.ts";
import { CollectionSectionEnum, PermissionTypeEnum } from "./enums.ts";
import { ItemInterface, ItemReviewType, ItemTypeEnum } from "./item.ts";
import {
  type Connection,
  connectionFromPage,
  OFFSET_ARG_DESCRIPTION,
  toPageArgs,
} from "./pagination.ts";
import { type PatchPolicy, patch, present } from "./patch.ts";
import { PlaceStubType } from "./tier-list.ts";
import { Viewer } from "./viewer.ts";

/* -------------------------------------------------------------------------- */
/* Enums                                                                       */
/* -------------------------------------------------------------------------- */

const CellarItemSortEnum = builder.enumType("CellarItemSort", {
  description:
    "In-cellar ordering. The actor holds every row (§2.1), so these sort a " +
    "cached list rather than issuing a query.",
  values: CELLAR_ITEM_SORTS,
});

export const CellarItemStatusEnum = builder.enumType("CellarItemStatus", {
  description:
    "Which bottles a cellar list holds. ACTIVE (not emptied) is the default: " +
    "the old UI hid empty bottles from every cellar list (UI parity decision 4).",
  values: CELLAR_ITEM_STATUSES,
});

/**
 * Six named counts rather than a `[{type, count}]` list: §1.5 refuses any
 * composite list that is not a connection's `edges`, and these are exactly the
 * six the old cards read (UI parity G1).
 */
export const ItemTypeCountsType = builder
  .objectRef<ItemTypeCountsDto>("ItemTypeCounts")
  .implement({
    description: "A count per item type, and their sum.",
    fields: (t) => ({
      total: t.exposeInt("total"),
      wine: t.int({ resolve: (counts) => counts.byType.WINE }),
      beer: t.int({ resolve: (counts) => counts.byType.BEER }),
      spirit: t.int({ resolve: (counts) => counts.byType.SPIRIT }),
      coffee: t.int({ resolve: (counts) => counts.byType.COFFEE }),
      sake: t.int({ resolve: (counts) => counts.byType.SAKE }),
      tea: t.int({ resolve: (counts) => counts.byType.TEA }),
    }),
  });

const CollectionStatsType = builder
  .objectRef<CollectionStatsDto>("CollectionStats")
  .implement({
    description:
      "The viewer's own collection: cellars they created or co-own, and the " +
      "bottles still in them. Never other people's cellars, however visible " +
      "(UI parity G36).",
    fields: (t) => ({
      cellarCount: t.exposeInt("cellarCount"),
      itemCounts: t.field({
        type: ItemTypeCountsType,
        description:
          "Bottles still in the cellar (not finished) per type — the count " +
          "every cellar card shows (decision D13). Two bottles of one wine " +
          "count 2.",
        resolve: (stats) => stats.itemCounts,
      }),
      openCount: t.int({
        description: "How many of them are open: `openCounts.total`.",
        resolve: (stats) => stats.openCounts.total,
      }),
      openCounts: t.field({
        type: ItemTypeCountsType,
        description: "The open ones of `itemCounts`, per type.",
        resolve: (stats) => stats.openCounts,
      }),
    }),
  });

const CellarSearchMatchEnum = builder.enumType("CellarSearchMatch", {
  description:
    "How a bottle answered an in-cellar search (X04): NAME — the phrase " +
    "matches the item's name; MEANING — the item's vector is within the " +
    "tuned distance cutoff of the phrase's.",
  values: CELLAR_SEARCH_MATCHES,
});

const CellarSearchMeaningEnum = builder.enumType("CellarSearchMeaning", {
  description:
    "Whether an `itemGroups` page used the vectors. UNAVAILABLE: the phrase " +
    "could not be embedded (no AI provider, out of allowance, a model " +
    "error), so the page holds name matches only. NOT_ASKED: no search.",
  values: CELLAR_SEARCH_MEANINGS,
});

export const CellarItemSourceEnum = builder.enumType("CellarItemSource", {
  description: "`cellar_items.source_type` — how the bottle got here.",
  values: CELLAR_ITEM_SOURCES,
});

/* -------------------------------------------------------------------------- */
/* ux-c L02 — drink windows and Drink soon                                     */
/* -------------------------------------------------------------------------- */

export const DrinkWindowSourceEnum = builder.enumType("DrinkWindowSource", {
  description:
    "Where one end of a drink window came from: USER — the owner's own " +
    "date; TYPICAL — the shelf-life table's rule of thumb for the style " +
    "(D29: never a model estimate).",
  values: ["USER", "TYPICAL"] as const,
});

export const sourceOf = (source: "user" | "typical" | null) =>
  source === null ? null : source === "user" ? "USER" : "TYPICAL";

const DrinkWindowType = builder
  .objectRef<DrinkWindow>("DrinkWindow")
  .implement({
    description:
      "When a bottle is at its best. Each end is the owner's own date where " +
      "they set one, otherwise the typical one for the style; either may be " +
      "null.",
    fields: (t) => ({
      from: t.expose("from", { type: "Date", nullable: true }),
      fromSource: t.field({
        type: DrinkWindowSourceEnum,
        nullable: true,
        resolve: (window) => sourceOf(window.fromSource),
      }),
      until: t.expose("until", { type: "Date", nullable: true }),
      untilSource: t.field({
        type: DrinkWindowSourceEnum,
        nullable: true,
        resolve: (window) => sourceOf(window.untilSource),
      }),
    }),
  });

const DrinkSoonReasonEnum = builder.enumType("DrinkSoonReason", {
  values: ["OPENED", "SEALED"] as const,
});

const DrinkSoonUrgencyEnum = builder.enumType("DrinkSoonUrgency", {
  description:
    "PAST: beyond its window. NOW: opened and inside its open life. SOON: " +
    "sealed, its window closing within the horizon.",
  values: ["PAST", "NOW", "SOON"] as const,
});

/* -------------------------------------------------------------------------- */
/* Object types                                                                */
/* -------------------------------------------------------------------------- */

export const CheckInType = builder.objectRef<CheckInDto>("CheckIn").implement({
  description:
    "One drink from one cellar item, as the cellar sees it. `userId` is who " +
    "it is *about* — `bulkCheckIn` writes rows on behalf of friends. The full " +
    "log entry (score, note, tags, place, companions) is `ItemCheckIn`.",
  fields: (t) => ({
    id: t.exposeID("id"),
    userId: t.exposeID("userId"),
    cellarItemId: t.exposeID("cellarItemId"),
    createdAt: t.expose("createdAt", { type: "DateTime" }),
    updatedAt: t.expose("updatedAt", { type: "DateTime" }),
  }),
});

export const CheckInConnection = builder.connectionObject(
  { type: CheckInType, name: "CheckInConnection" },
  { name: "CheckInEdge" },
);

export const CellarItemType = builder
  .objectRef<CellarItemDto>("CellarItem")
  .implement({
    description:
      "A bottle in a cellar: the item, plus what has happened to it.",
    fields: (t) => ({
      id: t.exposeID("id"),
      cellarId: t.exposeID("cellarId"),
      createdBy: t.exposeID("createdBy", {
        description: "Who put it in the cellar.",
      }),
      item: t.field({
        type: ItemInterface,
        description:
          "Resolved through the shared item DataLoader — one batched " +
          "`ItemActor.get` per page, not one per row (§1.5).",
        resolve: (cellarItem) => itemActorId(cellarItem.item),
      }),
      openAt: t.expose("openAt", { type: "DateTime", nullable: true }),
      emptyAt: t.expose("emptyAt", { type: "DateTime", nullable: true }),
      percentageRemaining: t.exposeFloat("percentageRemaining"),
      levelBeforeEmpty: t.field({
        type: "Float",
        nullable: true,
        description:
          "F-150 (H-103): the level this bottle had when it was finished — " +
          "what Put back restores. `updateCellarItem(emptyAt: null)` with " +
          "no `percentageRemaining` puts it back at this level itself. Null " +
          "when not finished, or finished from 0.",
        // Older DTOs (a stub, a cached payload) may not carry it.
        resolve: (cellarItem) => cellarItem.levelBeforeEmpty ?? null,
      }),
      displayImageId: t.exposeID("displayImageId", { nullable: true }),
      sourceType: t.field({
        type: CellarItemSourceEnum,
        nullable: true,
        resolve: (cellarItem) => cellarItem.sourceType,
      }),
      sourcePlaceId: t.exposeID("sourcePlaceId", { nullable: true }),
      sourceMenuItemId: t.exposeID("sourceMenuItemId", { nullable: true }),
      distance: t.exposeFloat("distance", {
        nullable: true,
        description:
          "Cosine distance to `semanticQuery` (0–2). Null on any other page.",
      }),
      createdAt: t.expose("createdAt", { type: "DateTime" }),
      updatedAt: t.expose("updatedAt", { type: "DateTime" }),
      // ux-c L02. All private to the cellar's owners: anyone else reads null.
      packagedOn: t.expose("packagedOn", {
        type: "Date",
        nullable: true,
        description:
          "Bottled, canned, roasted or packed on. Owners only; null to anyone else.",
      }),
      acquiredOn: t.expose("acquiredOn", {
        type: "Date",
        nullable: true,
        description: "Bought or received on. Owners only.",
      }),
      drinkFrom: t.expose("drinkFrom", {
        type: "Date",
        nullable: true,
        description:
          "The owner's own start of the drink window; overrides the typical one.",
      }),
      drinkUntil: t.expose("drinkUntil", {
        type: "Date",
        nullable: true,
        description:
          "The owner's own end of the drink window; overrides the typical one.",
      }),
      priceAmount: t.exposeFloat("priceAmount", {
        nullable: true,
        description: "What it cost, with `priceCurrency`. Owners only.",
      }),
      priceCurrency: t.exposeString("priceCurrency", {
        nullable: true,
        description: "ISO 4217, upper case. Set exactly when `priceAmount` is.",
      }),
      location: t.exposeString("location", {
        nullable: true,
        description: "Where it lives: 'Rack B, row 3'. Owners only.",
      }),
    }),
  });

const DrinkSoonBottleType = builder
  .objectRef<DrinkSoonDto>("DrinkSoonBottle")
  .implement({
    description:
      "One bottle under Drink soon (ux-c L02): opened and past its style's " +
      "shortest open life, or sealed with a window closing within three " +
      "months. Deterministic: the owner's dates, else the shelf-life table.",
    fields: (t) => ({
      bottle: t.field({
        type: CellarItemType,
        resolve: (soon) => soon.bottle,
      }),
      reason: t.field({
        type: DrinkSoonReasonEnum,
        resolve: (soon) => soon.reason,
      }),
      urgency: t.field({
        type: DrinkSoonUrgencyEnum,
        resolve: (soon) => soon.urgency,
      }),
      openDays: t.exposeInt("openDays", {
        nullable: true,
        description: "Opened: whole days since.",
      }),
      openLifeFromDays: t.int({
        nullable: true,
        description: "Opened: the style's typical shortest open life, in days.",
        resolve: (soon) => soon.openLifeDays?.[0] ?? null,
      }),
      openLifeUntilDays: t.int({
        nullable: true,
        description: "Opened: the style's typical longest open life, in days.",
        resolve: (soon) => soon.openLifeDays?.[1] ?? null,
      }),
      window: t.field({
        type: DrinkWindowType,
        nullable: true,
        description: "Sealed: the window, each end with its source.",
        resolve: (soon) => soon.window,
      }),
      typicalFor: t.exposeString("typicalFor", {
        nullable: true,
        description:
          "The style the typical row is for ('IPA'): label it 'typical for " +
          "…'. Null when only the owner's own dates made the window.",
      }),
    }),
  });

export const DrinkSoonConnection = builder.connectionObject(
  { type: DrinkSoonBottleType, name: "DrinkSoonConnection" },
  { name: "DrinkSoonEdge" },
);

/** How many of a viewer's own cellars Home's Drink soon reads. */
const DRINK_SOON_CELLARS = 20;
/** How many of each cellar's Drink soon bottles it reads. */
const DRINK_SOON_PER_CELLAR = 50;

/**
 * Home's Drink soon: every cellar the viewer created or co-owns (their
 * {@link DRINK_SOON_CELLARS} most recently active), each one's own list,
 * merged in Drink soon's one order (`compareDrinkSoon`). A cellar that
 * vanished between the list and the fan-out costs its own answer only.
 */
export const viewerDrinkSoon = async (
  context: ApiContext,
  viewerId: string,
): Promise<DrinkSoonDto[]> => {
  const mine = await context
    .actor(CellarsCollectionActorDescriptor, viewerCollectionActorId(viewerId))
    .list(pageArgs({ first: DRINK_SOON_CELLARS }), "MINE");
  const answers = await Promise.all(
    mine.entries.map(async ({ node: cellarId }) => {
      try {
        const page = await context
          .actor(CellarActorDescriptor, cellarId)
          .drinkSoon(pageArgs({ first: DRINK_SOON_PER_CELLAR }));
        return page.entries.map((entry) => entry.node);
      } catch {
        return [];
      }
    }),
  );
  return answers.flat().sort(compareDrinkSoon);
};

export const CellarItemConnection = builder.connectionObject(
  { type: CellarItemType, name: "CellarItemConnection" },
  { name: "CellarItemEdge" },
);

/**
 * X04's ×N. A connection's `edges` is the only composite list the schema
 * allows (§1.5); the group's members are ids, a scalar list, and the lead
 * bottle is the one the card draws.
 */
export const CellarItemGroupType = builder
  .objectRef<CellarItemGroupDto>("CellarItemGroup")
  .implement({
    description:
      "Identical bottles — every bottle of one catalog item in the list — as " +
      "one grid cell. The lead is the bottle the list's order put highest. " +
      "Keyless on purpose: one bottle leads different groups in different " +
      "lists (grouped, per bottle, a search), so a normalised cache keyed by " +
      "the lead would let one list's count overwrite another's.",
    fields: (t) => ({
      lead: t.field({
        type: CellarItemType,
        resolve: (group) => group.lead,
      }),
      bottleIds: t.idList({
        description: "Every bottle in the group, lead first, in list order.",
        resolve: (group) => [...group.bottleIds],
      }),
      // One fact per bottle, each list in `bottleIds` order. Lists of
      // scalars, not of bottles: a list of objects would be an unpaged read
      // (§1.5) that a query could multiply through each bottle's item. Dates
      // and locations are null for anyone but the owners, as on the bottle.
      bottleOpenAt: t.field({
        type: ["DateTime"],
        nullable: { list: false, items: true },
        resolve: (group) => group.bottles.map((bottle) => bottle.openAt),
      }),
      bottleEmptyAt: t.field({
        type: ["DateTime"],
        nullable: { list: false, items: true },
        resolve: (group) => group.bottles.map((bottle) => bottle.emptyAt),
      }),
      bottlePercentages: t.floatList({
        resolve: (group) =>
          group.bottles.map((bottle) => bottle.percentageRemaining),
      }),
      bottlePackagedOn: t.field({
        type: ["Date"],
        nullable: { list: false, items: true },
        resolve: (group) => group.bottles.map((bottle) => bottle.packagedOn),
      }),
      bottleAcquiredOn: t.field({
        type: ["Date"],
        nullable: { list: false, items: true },
        resolve: (group) => group.bottles.map((bottle) => bottle.acquiredOn),
      }),
      bottleDrinkFrom: t.field({
        type: ["Date"],
        nullable: { list: false, items: true },
        resolve: (group) => group.bottles.map((bottle) => bottle.drinkFrom),
      }),
      bottleDrinkUntil: t.field({
        type: ["Date"],
        nullable: { list: false, items: true },
        resolve: (group) => group.bottles.map((bottle) => bottle.drinkUntil),
      }),
      bottleLocations: t.stringList({
        nullable: { list: false, items: true },
        description:
          "Where each bottle lives, in `bottleIds` order. Null where none is " +
          "set, and for anyone but the cellar's owners.",
        resolve: (group) => group.bottles.map((bottle) => bottle.location),
      }),
      count: t.exposeInt("count", { description: "Bottles in the group." }),
      openCount: t.exposeInt("openCount", {
        description: "How many of them are open.",
      }),
      match: t.field({
        type: CellarSearchMatchEnum,
        nullable: true,
        description: "On a `search` page, how the item matched.",
        resolve: (group) => group.match,
      }),
    }),
  });

type CellarItemGroupConnectionShape = Connection<CellarItemGroupDto> & {
  readonly bottleCount: number;
  readonly meaning: CellarSearchMeaning;
};

export const CellarItemGroupConnection = builder.connectionObject(
  {
    type: CellarItemGroupType,
    name: "CellarItemGroupConnection",
    fields: (t) => ({
      bottleCount: t.int({
        description:
          "Bottles across every group of the whole list, not just this page " +
          "— counts are bottles (decision D13).",
        resolve: (connection) =>
          (connection as unknown as CellarItemGroupConnectionShape).bottleCount,
      }),
      meaning: t.field({
        type: CellarSearchMeaningEnum,
        resolve: (connection) =>
          (connection as unknown as CellarItemGroupConnectionShape).meaning,
      }),
    }),
  },
  { name: "CellarItemGroupEdge" },
);

const CellarDashboardType = builder
  .objectRef<CellarDashboardDto>("CellarDashboard")
  .implement({
    description:
      "The top of a cellar's page (X04, D3). Every count is bottles (D13).",
    fields: (t) => ({
      bottleCount: t.exposeInt("bottleCount", {
        description: "Bottles still in the cellar.",
      }),
      openCount: t.exposeInt("openCount", {
        description: "Open and not finished.",
      }),
      almostEmptyCount: t.exposeInt("almostEmptyCount", {
        description: `Open, not finished, at or under ${CELLAR_ALMOST_EMPTY_AT}% left.`,
      }),
      almostEmptyAt: t.int({
        description: "The percentage `almostEmptyCount` cuts at.",
        resolve: () => CELLAR_ALMOST_EMPTY_AT,
      }),
      finishedThisMonth: t.exposeInt("finishedThisMonth", {
        description: "Bottles finished this calendar month, in `timeZone`.",
      }),
      finishedCount: t.exposeInt("finishedCount", {
        description: "Every finished bottle.",
      }),
      addedRecently: t.exposeInt("addedRecently", {
        description: `Still in the cellar and added in the last ${CELLAR_RECENT_DAYS} days.`,
      }),
      recentDays: t.int({
        description: "The window `addedRecently` counts.",
        resolve: () => CELLAR_RECENT_DAYS,
      }),
      logsByMonth: t.intList({
        description:
          `Logs poured from this cellar's bottles per calendar month, the ` +
          `last ${CELLAR_LOG_MONTHS} months, oldest first; the last is ` +
          "`currentMonth`. Everyone's logs, as `checkIns` lists them.",
        resolve: (dashboard) => [...dashboard.logsByMonth],
      }),
      currentMonth: t.exposeString("currentMonth", {
        description: "`YYYY-MM` in `timeZone`.",
      }),
      timeZone: t.exposeString("timeZone", {
        description: "The IANA zone months were cut in.",
      }),
    }),
  });

/**
 * One batch, N parallel `CellarActor.get` calls — §1.5's "Pothos resolves ids
 * through a DataLoader that batches into parallel entity-actor calls".
 *
 * C3's `CellarsCollectionActor` returns a page of cellar ids, and this is what
 * turns them into cellars. A per-key failure comes back as an `Error` rather
 * than being thrown, so one cellar that vanished between the list and the
 * fan-out does not fail the whole page — and `CellarActor.get` re-checks
 * visibility itself, so the collection's filter is not the only gate.
 */
const loadCellars = async (
  keys: readonly string[],
  context: ApiContext,
): Promise<readonly (CellarDto | Error)[]> =>
  await Promise.all(
    keys.map(async (key): Promise<CellarDto | Error> => {
      try {
        return await context.actor(CellarActorDescriptor, key).get();
      } catch (cause) {
        return cause instanceof Error ? cause : new Error(String(cause));
      }
    }),
  );

export const CellarLoadable = builder.loadableObjectRef<CellarDto, string>(
  "Cellar",
  {
    load: loadCellars,
    toKey: (cellar) => cellar.id,
  },
);

export const CellarType = CellarLoadable.implement({
  description:
    "A collection. Visible when it is PUBLIC, or FRIENDS and you are a " +
    "friend of its creator, or you are its creator or a co-owner (§1.6).",
  fields: (t) => ({
    id: t.exposeID("id"),
    name: t.exposeString("name"),
    privacy: t.field({
      type: PermissionTypeEnum,
      resolve: (cellar) => cellar.privacy,
    }),
    createdById: t.exposeID("createdById"),
    coOwnerIds: t.exposeIDList("coOwnerIds", {
      description:
        "`cellar_owners`, excluding the creator — they own it by creating it.",
    }),
    itemCount: t.exposeInt("itemCount", {
      description:
        "Bottles still in the cellar: `itemCounts.total`, the shelf " +
        "header's number (CEL-18). Emptied ones are `finishedCount`.",
    }),
    finishedCount: t.exposeInt("finishedCount", {
      description:
        "Emptied bottles — the status segment's Finished (X04). Not part " +
        "of `itemCounts`, which counts what is still in the cellar (D13).",
    }),
    openCount: t.exposeInt("openCount", {
      description:
        "H5-181: bottles open and not finished — `dashboard.openCount`'s " +
        "number, without the dashboard's check-in read.",
    }),
    itemCounts: t.field({
      type: ItemTypeCountsType,
      description:
        "Non-empty bottles per item type (UI parity G1). Bottles, not " +
        "distinct items: two bottles of one wine count 2.",
      resolve: (cellar) => cellar.itemCounts,
    }),
    openCounts: t.field({
      type: ItemTypeCountsType,
      description: "The open ones of `itemCounts`, per type.",
      resolve: (cellar) => cellar.openCounts,
    }),
    place: t.field({
      type: PlaceStubType,
      nullable: true,
      description:
        "H5-186: where the cellar is; its point is the place's. Null when " +
        "unset, when it is somebody's unshared place you may not see, or " +
        "when you are not an owner or a friend of the creator (it can be a " +
        "home address).",
      resolve: (cellar) =>
        cellar.placeId === null ? null : { id: cellar.placeId },
    }),
    createdAt: t.expose("createdAt", { type: "DateTime" }),
    updatedAt: t.expose("updatedAt", { type: "DateTime" }),

    items: t.field({
      type: CellarItemConnection,
      description: "What is in the cellar.",
      args: {
        ...t.arg.connectionArgs(),
        sort: t.arg({ type: CellarItemSortEnum, required: false }),
        semanticQuery: t.arg.string({
          required: false,
          description:
            "Free text. Orders by cosine distance to the phrase's embedding, " +
            "ties by name; overrides `sort`.",
        }),
        types: t.arg({
          type: [ItemTypeEnum],
          required: false,
          description:
            "Only these item types; omitted or empty means all six. Filters " +
            "before paging, so `totalCount` follows it.",
        }),
        status: t.arg({
          type: CellarItemStatusEnum,
          required: false,
          defaultValue: "ACTIVE",
          description:
            "Filters before paging, like `types`. Defaults to ACTIVE: empty " +
            "bottles are hidden unless asked for.",
        }),
      },
      resolve: async (cellar, args, context) =>
        connectionFromPage(
          await context.actor(CellarActorDescriptor, cellar.id).items({
            page: toPageArgs(args),
            // `?? null`, not the raw value: an omitted Pothos arg is
            // `undefined`, and `undefined` does not survive `JSON.stringify`
            // on the way to the sidecar — the actor would receive a
            // two-key object where it expects three.
            sort: args.sort ?? null,
            semanticQuery: args.semanticQuery ?? null,
            types: args.types ?? null,
            // An explicit `status: null` is read as the default rather than
            // as "no filter", which ALL already spells.
            status: args.status ?? "ACTIVE",
          }),
        ),
    }),

    itemGroups: t.field({
      type: CellarItemGroupConnection,
      description:
        "X04: the cellar's grid. Identical bottles are one group (×N), " +
        "placed where the best-placed of them sits. With `search` the list " +
        "**narrows**: bottles whose item name matches first, then those " +
        "whose vector is within the tuned distance cutoff, and nothing " +
        "else — `items(semanticQuery:)` is the older re-sort of everything.",
      args: {
        ...t.arg.connectionArgs(),
        offset: t.arg.int({
          required: false,
          description: OFFSET_ARG_DESCRIPTION,
        }),
        sort: t.arg({ type: CellarItemSortEnum, required: false }),
        search: t.arg.string({
          required: false,
          description:
            "Free text that narrows; overrides `sort`, except " +
            "FINISHED_DESC, which orders what it kept by finish date.",
        }),
        types: t.arg({ type: [ItemTypeEnum], required: false }),
        status: t.arg({
          type: CellarItemStatusEnum,
          required: false,
          defaultValue: "ACTIVE",
        }),
        group: t.arg.boolean({
          required: false,
          defaultValue: true,
          description: "False gives one entry per bottle (the Finished diary).",
        }),
      },
      resolve: async (cellar, args, context) => {
        const page = await context
          .actor(CellarActorDescriptor, cellar.id)
          .itemGroups({
            page: toPageArgs(args),
            sort: args.sort ?? null,
            search: args.search ?? null,
            types: args.types ?? null,
            status: args.status ?? "ACTIVE",
            group: args.group ?? true,
          });
        return {
          ...connectionFromPage(page),
          bottleCount: page.bottleCount,
          meaning: page.meaning,
        };
      },
    }),

    dashboard: t.field({
      type: CellarDashboardType,
      description:
        "X04 / D3: open, almost empty, finished this month, recently " +
        "added, and the logs poured per month.",
      args: {
        timeZone: t.arg.string({
          required: false,
          description:
            "IANA zone months are cut in (`America/Chicago`). Unknown or " +
            "absent: UTC.",
        }),
      },
      resolve: (cellar, args, context) =>
        context
          .actor(CellarActorDescriptor, cellar.id)
          .dashboard({ timeZone: args.timeZone ?? null }),
    }),

    drinkSoon: t.field({
      type: DrinkSoonConnection,
      description:
        "ux-c L02: opened bottles past their style's open life (most " +
        "overdue first), then sealed ones whose window closes within " +
        "three months (soonest first). Owners only: anyone else who may " +
        "see the cellar gets an empty list.",
      args: t.arg.connectionArgs(),
      resolve: async (cellar, args, context) =>
        connectionFromPage(
          await context
            .actor(CellarActorDescriptor, cellar.id)
            .drinkSoon(toPageArgs(args)),
        ),
    }),

    checkIns: t.field({
      type: CheckInConnection,
      description:
        "This cellar's check-in history. Gated on the cellar's own " +
        "visibility, not on friendship with each drinker — see " +
        "`CellarActor`'s module doc for why the item-scoped list (C3) " +
        "differs.",
      args: t.arg.connectionArgs(),
      resolve: async (cellar, args, context) =>
        connectionFromPage(
          await context
            .actor(CellarActorDescriptor, cellar.id)
            .checkIns(toPageArgs(args)),
        ),
    }),
  }),
});

/**
 * One request's reads of "this person's review of this item", keyed
 * `"<itemActorId>|<userId>"`: a shelf page asks once per item, not once per
 * bottle (F-126).
 */
const reviewsByRequest = new WeakMap<
  ApiContext,
  DataLoader<string, ItemReviewDto | null>
>();

const reviewOf = (
  context: ApiContext,
  itemKey: string,
  userId: string,
): Promise<ItemReviewDto | null> => {
  let loader = reviewsByRequest.get(context);
  if (loader === undefined) {
    loader = new DataLoader<string, ItemReviewDto | null>(async (keys) => {
      const settled = await Promise.allSettled(
        keys.map((key) => {
          const [item = "", user = ""] = key.split("|");
          return context.actor(ItemActorDescriptor, item).reviewBy(user);
        }),
      );
      // A review that cannot be read is no rating, not a failed shelf.
      return settled.map((one) =>
        one.status === "fulfilled" ? one.value : null,
      );
    });
    reviewsByRequest.set(context, loader);
  }
  return loader.load(`${itemKey}|${userId}`);
};

/**
 * The cellar creator's review of this bottle's item. The owner is learned from
 * the bottle's own cellar through `CellarLoadable`, which re-applies
 * `canSeeCellar`: a cellar the viewer cannot see yields no owner, and so no
 * review is read on anyone's behalf. Anonymous viewers get nothing.
 */
const ownerReviewOf = async (
  bottle: CellarItemDto,
  context: ApiContext,
): Promise<ItemReviewDto | null> => {
  if (context.ctx.viewerId === null) return null;
  const cellar = await CellarLoadable.getDataloader(context)
    .load(bottle.cellarId)
    .catch(() => null);
  const owner = cellar?.createdById;
  if (owner === undefined || owner === "") return null;
  return reviewOf(context, itemActorId(bottle.item), owner);
};

builder.objectField(CellarItemType, "ownerReview", (t) =>
  t.field({
    type: ItemReviewType,
    nullable: true,
    description:
      "H5-162: the cellar creator's own review of this item (score and " +
      "note), so a friend's shelf can show the owner's note. Null when the " +
      "owner has not reviewed it, when the cellar is not visible, or for an " +
      "anonymous viewer. Never the viewer's own review unless the viewer is " +
      "the owner.",
    resolve: (bottle, _args, context) => ownerReviewOf(bottle, context),
  }),
);

builder.objectField(CellarItemType, "ownerScore", (t) =>
  t.float({
    nullable: true,
    description:
      "F-126 (Q-23): the cellar creator's own score for this item (0.5–5), " +
      "for a friend's shelf, where the tile shows the owner's rating, " +
      "read-only. Null when the owner has not rated it, or for an anonymous " +
      "viewer. Never the viewer's own score unless the viewer is the owner.",
    resolve: async (bottle, _args, context) =>
      (await ownerReviewOf(bottle, context))?.score ?? null,
  }),
);

const LeftCellarType = builder
  .objectRef<LeftCellar>("LeftCellar")
  .implement({ fields: (t) => ({ id: t.exposeID("id") }) });

const DeletedCellarType = builder
  .objectRef<DeletedCellar>("DeletedCellar")
  .implement({
    description: "The id of a cellar that is gone.",
    fields: (t) => ({ id: t.exposeID("id") }),
  });

const RemovedCellarItemType = builder
  .objectRef<RemovedCellarItem>("RemovedCellarItem")
  .implement({
    description: "The id of a cellar item that is gone.",
    fields: (t) => ({ id: t.exposeID("id") }),
  });

type BulkCheckInPayload = {
  readonly cellarItemId: string;
  readonly checkIns: readonly CheckInDto[];
};

const BulkCheckInPayloadType = builder
  .objectRef<BulkCheckInPayload>("BulkCheckInPayload")
  .implement({
    description: "The rows `bulkCheckIn` wrote, one per user id.",
    fields: (t) => ({
      cellarItemId: t.exposeID("cellarItemId"),
      checkIns: t.field({
        type: CheckInConnection,
        // A connection rather than `[CheckIn!]!` because §1.5 has no exception
        // for mutation payloads; the actor caps `userIds` at one page.
        args: t.arg.connectionArgs(),
        resolve: (payload, args) =>
          connectionFromPage(offsetPage(payload.checkIns, toPageArgs(args))),
      }),
    }),
  });

/* -------------------------------------------------------------------------- */
/* Inputs                                                                      */
/* -------------------------------------------------------------------------- */

export const ItemRefInput = builder.inputType("ItemRefInput", {
  description: "A typed reference to an item: which table, and which row.",
  fields: (t) => ({
    type: t.field({ type: ItemTypeEnum, required: true }),
    id: t.id({ required: true }),
  }),
});

const CreateCellarInput = builder.inputType("CreateCellarInput", {
  fields: (t) => ({
    name: t.string({ required: true }),
    privacy: t.field({ type: PermissionTypeEnum, required: false }),
    coOwnerIds: t.idList({
      required: false,
      description: "Co-owners besides you. You are filtered out if listed.",
    }),
    placeId: t.id({
      required: false,
      description:
        "H5-186: where the cellar is. A place you may see, else NotFoundError.",
    }),
  }),
});

const UpdateCellarInput = builder.inputType("UpdateCellarInput", {
  description:
    "Only the fields you pass are written. `coOwnerIds` is the complete new " +
    "set, not a delta — omit it to leave owners alone, pass [] to clear them " +
    "(null is a ValidationError). " +
    "Changing it requires being the creator, not merely an owner.",
  fields: (t) => ({
    name: t.string({ required: false }),
    privacy: t.field({ type: PermissionTypeEnum, required: false }),
    coOwnerIds: t.idList({ required: false }),
    placeId: t.id({
      required: false,
      description:
        "H5-186: where the cellar is; null clears it. Any owner may set it, " +
        "to a place they may see (NotFoundError otherwise).",
    }),
  }),
});

const AddCellarItemInput = builder.inputType("AddCellarItemInput", {
  fields: (t) => ({
    item: t.field({ type: ItemRefInput, required: true }),
    cellarItemId: t.id({
      required: false,
      description:
        "Mint it yourself to make the call idempotent (§8.4); otherwise the " +
        "server does.",
    }),
    percentageRemaining: t.float({ required: false }),
    displayImageId: t.id({ required: false }),
    openAt: t.field({ type: "DateTime", required: false }),
    emptyAt: t.field({ type: "DateTime", required: false }),
    sourceType: t.field({ type: CellarItemSourceEnum, required: false }),
    sourcePlaceId: t.id({ required: false }),
    sourceMenuItemId: t.id({ required: false }),
    packagedOn: t.field({ type: "Date", required: false }),
    acquiredOn: t.field({ type: "Date", required: false }),
    drinkFrom: t.field({ type: "Date", required: false }),
    drinkUntil: t.field({ type: "Date", required: false }),
    priceAmount: t.float({
      required: false,
      description: "Set with `priceCurrency`; null clears both.",
    }),
    priceCurrency: t.string({
      required: false,
      description: "ISO 4217 ('EUR').",
    }),
    location: t.string({
      required: false,
      description: "At most 80 characters.",
    }),
  }),
});

const UpdateCellarItemInput = builder.inputType("UpdateCellarItemInput", {
  fields: (t) => ({
    percentageRemaining: t.float({ required: false }),
    displayImageId: t.id({ required: false }),
    openAt: t.field({ type: "DateTime", required: false }),
    emptyAt: t.field({ type: "DateTime", required: false }),
    packagedOn: t.field({ type: "Date", required: false }),
    acquiredOn: t.field({ type: "Date", required: false }),
    drinkFrom: t.field({ type: "Date", required: false }),
    drinkUntil: t.field({ type: "Date", required: false }),
    priceAmount: t.float({
      required: false,
      description: "Set with `priceCurrency`; null clears both.",
    }),
    priceCurrency: t.string({
      required: false,
      description: "ISO 4217 ('EUR').",
    }),
    location: t.string({
      required: false,
      description: "At most 80 characters.",
    }),
    cellarId: t.id({
      required: false,
      description:
        "Move the bottle to this cellar, which the viewer must be able to " +
        "write. A move clears `location` unless the same input sets it; the " +
        "bottle's logs follow it. Its " +
        "own cellar is a no-op.",
    }),
  }),
});

/* -------------------------------------------------------------------------- */
/* Argument marshalling                                                        */
/* -------------------------------------------------------------------------- */

export const toItemRef = (input: { type: ItemType; id: string }): ItemRef => ({
  type: input.type,
  id: String(input.id),
});

const toCreateInput = (input: {
  name: string;
  privacy?: PermissionType | null;
  coOwnerIds?: readonly string[] | null;
  placeId?: string | number | null;
}): CreateCellarInputType => ({
  name: input.name,
  ...(present(input.privacy) ? { privacy: input.privacy } : {}),
  ...(present(input.coOwnerIds)
    ? { coOwnerIds: input.coOwnerIds.map(String) }
    : {}),
  ...(present(input.placeId) ? { placeId: String(input.placeId) } : {}),
});

const UPDATE_CELLAR = {
  name: "keep",
  privacy: "keep",
  // The list replaces the co-owner set wholesale, so `[]` is how you clear
  // it. A nullable list input does accept an explicit `null`, distinct from
  // absent, but the actor has no meaning for it (`normaliseOwners` expects a
  // list), so it is refused rather than silently read as "leave it".
  coOwnerIds: { policy: "reject", map: (ids) => ids.map(String) },
  // H5-186: `null` clears where the cellar is.
  placeId: { policy: "clearable", map: String },
} satisfies PatchPolicy<typeof UpdateCellarInput.$inferInput>;

export const toAddItemInput = (input: {
  item: { type: ItemType; id: string };
  cellarItemId?: string | null;
  percentageRemaining?: number | null;
  displayImageId?: string | null;
  openAt?: string | null;
  emptyAt?: string | null;
  sourceType?: CellarItemSource | null;
  sourcePlaceId?: string | null;
  sourceMenuItemId?: string | null;
  packagedOn?: string | null;
  acquiredOn?: string | null;
  drinkFrom?: string | null;
  drinkUntil?: string | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  location?: string | null;
}): AddCellarItemInputType => ({
  item: toItemRef(input.item),
  ...(present(input.cellarItemId)
    ? { cellarItemId: String(input.cellarItemId) }
    : {}),
  ...(present(input.percentageRemaining)
    ? { percentageRemaining: input.percentageRemaining }
    : {}),
  displayImageId: input.displayImageId ?? null,
  openAt: input.openAt ?? null,
  emptyAt: input.emptyAt ?? null,
  sourceType: input.sourceType ?? null,
  sourcePlaceId: input.sourcePlaceId ?? null,
  sourceMenuItemId: input.sourceMenuItemId ?? null,
  packagedOn: input.packagedOn ?? null,
  acquiredOn: input.acquiredOn ?? null,
  drinkFrom: input.drinkFrom ?? null,
  drinkUntil: input.drinkUntil ?? null,
  priceAmount: input.priceAmount ?? null,
  priceCurrency: input.priceCurrency ?? null,
  location: input.location ?? null,
});

const UPDATE_CELLAR_ITEM = {
  percentageRemaining: "keep",
  displayImageId: "clearable",
  openAt: "clearable",
  emptyAt: "clearable",
  packagedOn: "clearable",
  acquiredOn: "clearable",
  drinkFrom: "clearable",
  drinkUntil: "clearable",
  priceAmount: "clearable",
  priceCurrency: "clearable",
  location: "clearable",
  // `null` is the same as absent: no move.
  cellarId: { policy: "keep", map: String },
} satisfies PatchPolicy<typeof UpdateCellarItemInput.$inferInput>;

/* -------------------------------------------------------------------------- */
/* Root fields                                                                 */
/* -------------------------------------------------------------------------- */

builder.queryField("cellar", (t) =>
  t.field({
    type: CellarType,
    description:
      "One cellar by id. `NotFoundError` covers both 'no such cellar' and " +
      "'not yours to see' — they are indistinguishable on purpose (§1.6).",
    errors: {},
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(CellarActorDescriptor, String(args.id)).get(),
  }),
);

export const CellarConnection = builder.connectionObject(
  { type: CellarType, name: "CellarConnection" },
  { name: "CellarEdge" },
);

builder.queryField("myCellars", (t) =>
  t.field({
    type: CellarConnection,
    description:
      "`/cellars` — every cellar the viewer may see: their own, ones they " +
      "co-own, and other people's that are PUBLIC or FRIENDS-and-a-friend " +
      "(C3's `CellarsCollectionActor`, §2.2). The collection returns ids; " +
      "the `Cellar` DataLoader batches them into parallel `CellarActor.get` " +
      "calls (§1.5). Ordered with the viewer's own and co-owned cellars " +
      "first, then the rest, each by most recent activity: a bottle added " +
      "or changed, or a check-in (decision D13). `section` narrows to one " +
      "part of that set — Yours, From friends or Discover (decision D2).",
    args: {
      ...t.arg.connectionArgs(),
      section: t.arg({
        type: CollectionSectionEnum,
        required: false,
        description:
          "Omit for every visible cellar; `MINE` for the viewer's own and " +
          "co-owned ones only.",
      }),
    },
    errors: {},
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null) throw new ForbiddenError("sign in to see cellars");
      const section = args.section ?? null;
      const page = await context
        .actor(
          CellarsCollectionActorDescriptor,
          section === null
            ? viewerCollectionActorId(viewerId)
            : cellarsSectionActorId(viewerId, section),
        )
        .list(toPageArgs(args), section);
      return connectionFromPage(page);
    },
  }),
);

/** X04's fan-out: how many of your cellars a search asks, at most. */
const ELSEWHERE_CELLARS = 24;
/** And how many groups each may answer with. */
const ELSEWHERE_PER_CELLAR = 5;

type ElsewhereHit = {
  readonly cellarId: string;
  readonly group: CellarItemGroupDto;
};

const CellarSearchElsewhereHitType = builder
  .objectRef<ElsewhereHit>("CellarSearchElsewhereHit")
  .implement({
    description:
      "A bottle in another of your cellars whose name matches the phrase — " +
      "'Lagavulin is in Bar Cart' (X04).",
    fields: (t) => ({
      cellar: t.field({
        type: CellarType,
        resolve: (hit) => hit.cellarId,
      }),
      group: t.field({
        type: CellarItemGroupType,
        resolve: (hit) => hit.group,
      }),
    }),
  });

const CellarSearchElsewhereConnection = builder.connectionObject(
  {
    type: CellarSearchElsewhereHitType,
    name: "CellarSearchElsewhereConnection",
  },
  { name: "CellarSearchElsewhereEdge" },
);

builder.queryField("cellarSearchElsewhere", (t) =>
  t.field({
    type: CellarSearchElsewhereConnection,
    description:
      "X04's cross-cellar fan-out: bottles still in **your** other cellars " +
      "(created or co-owned) whose item name matches `search` — 'Lagavulin " +
      "is in Bar Cart'. By name only, so no model call; your " +
      `${ELSEWHERE_CELLARS} most recently active cellars, at most ` +
      `${ELSEWHERE_PER_CELLAR} matches each, in that cellar order.`,
    errors: {},
    args: {
      ...t.arg.connectionArgs(),
      search: t.arg.string({ required: true }),
      excludeCellarId: t.arg.id({
        required: false,
        description: "The cellar being searched, left out of the answer.",
      }),
    },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null) throw new ForbiddenError("sign in to search");
      const paging = toPageArgs(args);
      const search = args.search.trim();
      const empty = connectionFromPage(offsetPage<ElsewhereHit>([], paging));
      if (search === "") return empty;
      const exclude = present(args.excludeCellarId)
        ? String(args.excludeCellarId).toLowerCase()
        : null;
      const mine = await context
        .actor(
          CellarsCollectionActorDescriptor,
          viewerCollectionActorId(viewerId),
        )
        .list({ first: ELSEWHERE_CELLARS + 1, after: null }, "MINE");
      const cellarIds = mine.entries
        .map((entry) => entry.node)
        .filter((id) => id.toLowerCase() !== exclude)
        .slice(0, ELSEWHERE_CELLARS);
      const answers = await Promise.all(
        cellarIds.map(async (cellarId) => {
          try {
            const groups = await context
              .actor(CellarActorDescriptor, cellarId)
              .nameMatches({ search, limit: ELSEWHERE_PER_CELLAR });
            return groups.map((group) => ({ cellarId, group }));
          } catch {
            // One cellar that vanished (or was unshared) between the list
            // and the fan-out costs its own answer, not everyone's.
            return [];
          }
        }),
      );
      return connectionFromPage(offsetPage(answers.flat(), paging));
    },
  }),
);

builder.mutationField("createCellar", (t) =>
  t.field({
    type: CellarType,
    description:
      "Creates a cellar. The id is minted here and the actor addressed by it " +
      "before any row exists — the provisional-id pattern every `create` uses.",
    errors: {},
    args: { input: t.arg({ type: CreateCellarInput, required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, randomUUID())
        .create(toCreateInput(args.input)),
  }),
);

builder.mutationField("updateCellar", (t) =>
  t.field({
    type: CellarType,
    description:
      "Renames, re-privacies and re-owners a cellar in one transaction.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      input: t.arg({ type: UpdateCellarInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .update(
          patch(args.input, UPDATE_CELLAR) satisfies UpdateCellarInputType,
        ),
  }),
);

builder.mutationField("deleteCellar", (t) =>
  t.field({
    type: DeletedCellarType,
    description:
      "The creator's alone. `ConflictError` if the cellar still holds items.",
    errors: {},
    args: { cellarId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(CellarActorDescriptor, String(args.cellarId)).delete(),
  }),
);

builder.mutationField("restoreCellar", (t) =>
  t.field({
    type: CellarType,
    description:
      "CELLAR-14: Undo for `deleteCellar`, for a day, under the same id: the " +
      "name, privacy, place and co-owners (those still your friends). The " +
      "creator's alone; `NotFoundError` for anyone else, and after the day. " +
      "Again is a no-op.",
    errors: {},
    args: { cellarId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(CellarActorDescriptor, String(args.cellarId)).restore(),
  }),
);

builder.mutationField("leaveCellar", (t) =>
  t.field({
    type: LeftCellarType,
    description:
      "CELLAR-19: a co-owner takes themselves out of a cellar. Its bottles " +
      "stay. `ConflictError` for the creator, who deletes it instead.",
    errors: {},
    args: { cellarId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(CellarActorDescriptor, String(args.cellarId)).leave(),
  }),
);

builder.mutationField("addItemToCellar", (t) =>
  t.field({
    type: CellarItemType,
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      input: t.arg({ type: AddCellarItemInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .addItem(toAddItemInput(args.input)),
  }),
);

builder.mutationField("updateCellarItem", (t) =>
  t.field({
    type: CellarItemType,
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
      input: t.arg({ type: UpdateCellarItemInput, required: true }),
    },
    resolve: async (_root, args, context) => {
      const bottle = await context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .updateItem(
          String(args.cellarItemId),
          patch(
            args.input,
            UPDATE_CELLAR_ITEM,
          ) satisfies UpdateCellarItemInputType,
        );
      // DESK-3: a move is written by the cellar it leaves, so the one it
      // enters could answer the next read from its old list. The bottle has
      // moved either way, so a failure here only leaves that window open.
      if (bottle.cellarId !== String(args.cellarId).toLowerCase()) {
        await context
          .actor(CellarActorDescriptor, bottle.cellarId)
          .bottleMovedIn()
          .catch((error: unknown) =>
            emit({
              name: "cellar.moved_in_failed",
              severity: "WARN",
              message: `cellar ${bottle.cellarId} was not told of a bottle moved into it`,
              attributes: { "error.message": String(error) },
            }),
          );
      }
      return bottle;
    },
  }),
);

builder.mutationField("removeItemFromCellar", (t) =>
  t.field({
    type: RemovedCellarItemType,
    description:
      "Removes the bottle. Its check-ins are kept, detached from it: they " +
      "are the drinkers' history, not the bottle's (X02).",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .removeItem(String(args.cellarItemId)),
  }),
);

builder.mutationField("restoreCellarItem", (t) =>
  t.field({
    type: CellarItemType,
    description:
      "F-79: Undo for `removeItemFromCellar` — the bottle back under its own " +
      "id and `createdAt`, so it returns to its place in the list. Creator " +
      "or co-owner; again is a no-op. The check-ins the removal detached " +
      "stay detached.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
      createdAt: t.arg({ type: "DateTime", required: true }),
      input: t.arg({ type: AddCellarItemInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context.actor(CellarActorDescriptor, String(args.cellarId)).restoreItem({
        ...toAddItemInput(args.input),
        cellarItemId: String(args.cellarItemId),
        createdAt: String(args.createdAt),
      }),
  }),
);

builder.mutationField("setCellarItemPercentage", (t) =>
  t.field({
    type: CellarItemType,
    description:
      "With `expectedPercentage`, a bottle at another level (or finished) is " +
      "left alone: a `ConflictError` with reason LEVEL_CHANGED or " +
      "BOTTLE_FINISHED. Without it the level is set whatever it was.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
      percentageRemaining: t.arg.float({ required: true }),
      expectedPercentage: t.arg.float({
        description: "The level this change was worked out from.",
      }),
      openAt: t.arg({
        type: "DateTime",
        description:
          "Opens a sealed bottle at this time; one already open keeps its " +
          "own. An explicit null seals it again (Undo of a first pour).",
      }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .setItemPercentage(
          String(args.cellarItemId),
          args.percentageRemaining,
          {
            ...(present(args.expectedPercentage)
              ? { expected: args.expectedPercentage }
              : {}),
            ...(args.openAt === undefined
              ? {}
              : { openAt: args.openAt === null ? null : String(args.openAt) }),
          },
        ),
  }),
);

builder.mutationField("openCellarItem", (t) =>
  t.field({
    type: CellarItemType,
    description: "Idempotent: an already-open bottle keeps its `openAt`.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .openItem(String(args.cellarItemId)),
  }),
);

builder.mutationField("emptyCellarItem", (t) =>
  t.field({
    type: CellarItemType,
    description: "Idempotent, and implies open.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .emptyItem(String(args.cellarItemId)),
  }),
);

/**
 * X02: both bottle check-ins are `CheckInActor.log` now — a log is about an
 * item, poured from this bottle. The GraphQL shape is unchanged (`CheckIn`
 * carries the `cellarItemId` you named), and so is the rule: the cellar must
 * be visible to you, and everyone in `userIds` must be you or a friend. The
 * richer form — score, note, tags, place, photo, no bottle at all — is
 * `logDrink` (`check-in.ts`).
 */
const loggedRows = (
  logged: LoggedDrinkDto,
  cellarItemId: string,
): CheckInDto[] => {
  const at = logged.entry.createdAt;
  return logged.rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    cellarItemId: logged.cellarItemId ?? cellarItemId,
    createdAt: at,
    updatedAt: at,
  }));
};

builder.mutationField("checkIn", (t) =>
  t.field({
    type: CheckInType,
    description:
      "Records that you drank from this bottle. Requires the cellar to be " +
      "visible to you. The quick form of `logDrink`.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
      checkInId: t.arg.id({
        required: false,
        description: "Mint it yourself to make the call idempotent (§8.4).",
      }),
    },
    resolve: async (_root, args, context): Promise<CheckInDto> => {
      const cellarItemId = String(args.cellarItemId);
      const id = present(args.checkInId)
        ? String(args.checkInId)
        : randomUUID();
      const logged = await context.actor(CheckInActorDescriptor, id).log({
        bottle: { cellarId: String(args.cellarId), cellarItemId },
      });
      const [own] = loggedRows(logged, cellarItemId);
      if (own === undefined) {
        throw new ForbiddenError("the check-in wrote no row");
      }
      return own;
    },
  }),
);

builder.mutationField("bulkCheckIn", (t) =>
  t.field({
    type: BulkCheckInPayloadType,
    description:
      "Records the drink for you and your friends at the table. Every id " +
      "must be you or a friend of yours; one that is not rejects the call. " +
      "The rows share one occasion, so each entry says who else was there.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemId: t.arg.id({ required: true }),
      userIds: t.arg.idList({ required: true }),
    },
    resolve: async (_root, args, context): Promise<BulkCheckInPayload> => {
      const cellarItemId = String(args.cellarItemId);
      const logged = await context
        .actor(CheckInActorDescriptor, randomUUID())
        .log({
          bottle: { cellarId: String(args.cellarId), cellarItemId },
          companionIds: args.userIds.map(String),
          // `bulkCheckIn` writes exactly the rows it is given: you drank only
          // if your own id is among them, which the actor reads as "include
          // yourself" (`LogDrinkInput.includeSelf`).
          includeSelf: false,
        });
      return { cellarItemId, checkIns: loggedRows(logged, cellarItemId) };
    },
  }),
);

const BottleSearchHitType = builder
  .objectRef<BottleSearchHit>("BottleSearchHit")
  .implement({
    description:
      "One item you have open bottles of, in one of your cellars (X12's " +
      '"Your bottles").',
    fields: (t) => ({
      cellarItemId: t.exposeID("cellarItemId", {
        description:
          "The bottle a tap opens: one already opened, else the oldest.",
      }),
      cellarId: t.exposeID("cellarId"),
      cellarName: t.exposeString("cellarName"),
      bottleCount: t.exposeInt("bottleCount", {
        description: "Open bottles of this item in this cellar, at least 1.",
      }),
      item: t.field({
        type: ItemInterface,
        description: "The item. One batched loader call per page.",
        resolve: (hit) => itemActorId(hit.item),
      }),
    }),
  });

const BottleSearchConnection = builder.connectionObject(
  { type: BottleSearchHitType, name: "BottleSearchConnection" },
  { name: "BottleSearchEdge" },
);

builder.objectField(Viewer, "bottleSearch", (t) =>
  t.field({
    type: BottleSearchConnection,
    description:
      'X12 — universal search\'s "Your bottles": open bottles in cellars ' +
      "you created or co-own whose item name contains the term (or, for a " +
      "typo, matches it closely), one hit per item per cellar — exact names " +
      "first. By name only, so it answers the same with or without an AI " +
      "provider. Never a friend's bottle, however visible its cellar. " +
      "`totalCount` counts every match, also past `limit`.",
    args: {
      ...t.arg.connectionArgs(),
      term: t.arg.string({ required: true }),
      limit: t.arg.int({
        required: false,
        description:
          `How many hits the actor returns — 1 to ${BOTTLE_SEARCH_RESULT_CAP}, ` +
          `${BOTTLE_SEARCH_RESULT_CAP} when omitted. Not pagination: ` +
          "`first`/`after` page this set.",
      }),
    },
    resolve: async (viewer, args, context) => {
      const found = await context
        .actor(
          CellarsCollectionActorDescriptor,
          viewerCollectionActorId(viewer.id),
        )
        .findBottles({ term: args.term, limit: args.limit ?? null });
      return {
        ...connectionFromPage(offsetPage(found.hits, toPageArgs(args))),
        totalCount: found.totalCount,
      };
    },
  }),
);

builder.objectField(Viewer, "collectionStats", (t) =>
  t.field({
    type: CollectionStatsType,
    description:
      "The /search landing line. Counts only cellars you created or co-own — " +
      "`myCellars` also lists other people's visible cellars, so summing it " +
      "over-counts (UI parity G36).",
    resolve: (viewer, _args, context) =>
      context
        .actor(
          CellarsCollectionActorDescriptor,
          viewerCollectionActorId(viewer.id),
        )
        .stats(),
  }),
);

/* -------------------------------------------------------------------------- */
/* qa2 PR 2: every bottle of yours, as one list                                */
/* -------------------------------------------------------------------------- */

const ViewerItemGroupType = builder
  .objectRef<ViewerItemGroupDto>("ViewerItemGroup")
  .implement({
    description:
      "Identical bottles in one of your cellars. The same drink in two " +
      "cellars is two groups.",
    fields: (t) => ({
      cellar: t.field({ type: CellarType, resolve: (hit) => hit.cellarId }),
      group: t.field({
        type: CellarItemGroupType,
        resolve: (hit) => hit.group,
      }),
    }),
  });

type ViewerItemGroupConnectionShape = Connection<ViewerItemGroupDto> & {
  readonly bottleCount: number;
  readonly meaning: CellarSearchMeaning;
};

const ViewerItemGroupConnection = builder.connectionObject(
  {
    type: ViewerItemGroupType,
    name: "ViewerItemGroupConnection",
    fields: (t) => ({
      bottleCount: t.int({
        description:
          "Bottles across every group of the whole list, not just this page.",
        resolve: (connection) =>
          (connection as unknown as ViewerItemGroupConnectionShape).bottleCount,
      }),
      meaning: t.field({
        type: CellarSearchMeaningEnum,
        resolve: (connection) =>
          (connection as unknown as ViewerItemGroupConnectionShape).meaning,
      }),
    }),
  },
  { name: "ViewerItemGroupEdge" },
);

builder.objectField(Viewer, "itemGroups", (t) =>
  t.field({
    type: ViewerItemGroupConnection,
    description:
      "`Cellar.itemGroups` over every cellar you created or co-own, always " +
      "grouped. A cellar's own arguments, less `group`.",
    args: {
      ...t.arg.connectionArgs(),
      offset: t.arg.int({
        required: false,
        description: OFFSET_ARG_DESCRIPTION,
      }),
      sort: t.arg({ type: CellarItemSortEnum, required: false }),
      search: t.arg.string({
        required: false,
        description:
          "Free text that narrows; overrides `sort`, as on a cellar.",
      }),
      types: t.arg({ type: [ItemTypeEnum], required: false }),
      status: t.arg({
        type: CellarItemStatusEnum,
        required: false,
        defaultValue: "ACTIVE",
      }),
    },
    resolve: async (viewer, args, context) => {
      const page = await context
        .actor(
          CellarsCollectionActorDescriptor,
          viewerCollectionActorId(viewer.id),
        )
        .itemGroups({
          page: toPageArgs(args),
          sort: args.sort ?? null,
          search: args.search ?? null,
          types: args.types ?? null,
          status: args.status ?? "ACTIVE",
        });
      return {
        ...connectionFromPage(page),
        bottleCount: page.bottleCount,
        meaning: page.meaning,
      };
    },
  }),
);
