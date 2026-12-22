/**
 * The tier-list aggregate's GraphQL surface — B7 (migration plan §2.1, §8.3).
 *
 * Every field here is one `TierListActor` call, same shape as `cellar.ts`:
 * `Query.tierList` names an actor id, `TierList.items` is a connection on the
 * *object* (§1.5: "child lists are paged from the owner"), and each mutation
 * is an imperative command mapped onto exactly one `TierListActorInterface`
 * method.
 *
 * ## Items and places, modelled as two sibling fields — not a union
 *
 * `TierListItemDto.entry` is `ItemRef`'s six types plus `"PLACE"` (see the
 * contracts module doc for why). There is no `PlaceActor` yet (B5), so there
 * is no batched loader a `Place` field could resolve through the way
 * `Item.ts`'s `ItemInterface` does. Rather than invent one, `TierListItem`
 * exposes:
 *
 *   - `entryType` — always present, the discriminator;
 *   - `item` — the existing `Item` interface, resolved through its DataLoader,
 *     non-null exactly when `entryType !== PLACE`;
 *   - `place` — a minimal `Place` type (id only), non-null exactly when
 *     `entryType === PLACE`.
 *
 * A GraphQL union was considered and rejected: `Item` is itself an
 * *interface* (Wine/Beer/…), and a union's members must be object types, so
 * a `TierListEntry = Item | Place` union would need the six concrete item
 * types re-exported from `item.ts` (B2's file, out of scope here) rather than
 * reused as the interface already is elsewhere in the schema. Two nullable
 * sibling fields cost nothing extra and need no changes to B2's file.
 *
 * **`Place` here is intentionally minimal** (`id` only) — B5 should extend
 * this same type with real fields when `PlaceActor` exists, not declare a
 * second `Place` type.
 */
import { randomUUID } from "node:crypto";
import type {
  AddTierListItemInput as AddTierListItemInputType,
  AddTierListItemsResult,
  CreateTierListInput as CreateTierListInputType,
  DeletedTierList,
  ItemCardWithReviewDto,
  ItemType,
  PermissionType,
  RemovedTierListItem,
  TierListAlsoOnDto,
  TierListDto,
  TierListEditDto,
  TierListEditHistoryDto,
  TierListEntryRef,
  TierListEntryType,
  TierListHistoryStepResult,
  TierListItemDto,
  TierListSuggestionDto,
  TierListTemplateDto,
  TierListTryNextDto,
  UpdateTierListInput as UpdateTierListInputType,
} from "@cellar-assistant/contracts";
import {
  ForbiddenError,
  ItemActorDescriptor,
  itemActorId,
  MAX_BATCH_ADD,
  offsetPage,
  SUGGESTIONS_PER_SECTION,
  TIER_LIST_EDIT_KINDS,
  TIER_LIST_ENTRY_TYPES,
  TIER_LIST_INSIGHTS_STATUSES,
  TIER_LIST_STARTS,
  TIER_LIST_SUGGESTION_SECTIONS,
  TierListActorDescriptor,
  TierListsCollectionActorDescriptor,
  TRY_NEXT_LIMIT,
  TRY_NEXT_REASONS,
  viewerCollectionActorId,
} from "@cellar-assistant/contracts";
import DataLoader from "dataloader";
import type { ApiContext } from "../context.ts";
import { builder } from "./builder.ts";
import { CollectionSectionEnum, PermissionTypeEnum } from "./enums.ts";
import { ActorErrorReasonEnum } from "./errors.ts";
import { ItemInterface, type ItemParent, ItemReviewType } from "./item.ts";
import {
  connectionFromPage,
  OFFSET_ARG_DESCRIPTION,
  toPageArgs,
} from "./pagination.ts";
import { type PatchPolicy, patch, present } from "./patch.ts";
import { UserProfileType } from "./user.ts";
import { Viewer } from "./viewer.ts";

/* -------------------------------------------------------------------------- */
/* Enums                                                                       */
/* -------------------------------------------------------------------------- */

export const TierListEntryTypeEnum = builder.enumType("TierListEntryType", {
  description:
    "Everything a tier list can rank: the six Item types, plus PLACE — the " +
    "value `item_type` (a Postgres enum) cannot represent, which is why " +
    "`tier_list_items.type` stays `text` (A3's finding).",
  values: TIER_LIST_ENTRY_TYPES,
});

const TierListStartEnum = builder.enumType("TierListStart", {
  description:
    "X16: how a new list starts — EMPTY, or RATINGS: pre-banded from " +
    "everything of its type you have rated.",
  values: TIER_LIST_STARTS,
});

const TierListSuggestionSectionEnum = builder.enumType(
  "TierListSuggestionSection",
  {
    description:
      "X16: Add entry's sections. IN_CELLARS: items of the list's type in a " +
      "cellar you made or co-own. TASTED: what you rated or logged (a place " +
      "list: rated, visited, or a drink logged there). FRIENDS_RANKED: what " +
      "friends ranked on their own lists you may see. An entry is in the " +
      "first section that has it; none is on the list already.",
    values: TIER_LIST_SUGGESTION_SECTIONS,
  },
);

const TierListTryNextReasonEnum = builder.enumType("TierListTryNextReason", {
  description:
    "X16: why a card is in Try this next. FRIEND_RANKED: a friend put it in " +
    "one of their top two bands. LIKE_TOP: it sits next to one of this " +
    "list's top-two-band entries in the catalog. LIKE_LOVED: next to an item " +
    "you love. Never a score.",
  values: TRY_NEXT_REASONS,
});

/* -------------------------------------------------------------------------- */
/* Object types                                                                */
/* -------------------------------------------------------------------------- */

type PlaceStub = { readonly id: string };

/**
 * Deliberately minimal — see the module doc. B5 extends this type; it does
 * not declare a second one.
 */
export const PlaceStubType = builder.objectRef<PlaceStub>("Place").implement({
  description:
    "A place, by id. There is no `PlaceActor` yet (plan workstream B5), so " +
    "there is nothing here to resolve further fields through — extend this " +
    "type when B5 lands rather than declaring a new one.",
  fields: (t) => ({
    id: t.exposeID("id"),
  }),
});

const toItemRef = (
  entry: TierListEntryRef,
): { type: ItemType; id: string } => ({
  // Safe: every caller of this helper has already excluded "PLACE".
  type: entry.type as ItemType,
  id: entry.id,
});

const TierListAlsoOnType = builder
  .objectRef<TierListAlsoOnDto>("TierListAlsoOn")
  .implement({
    description:
      "F-7: another of the list owner's tier lists holding an entry, and the " +
      "entry's band there.",
    fields: (t) => ({
      listId: t.exposeID("listId"),
      listName: t.exposeString("listName"),
      band: t.exposeInt("band"),
    }),
  });

const TierListAlsoOnConnection = builder.connectionObject(
  { type: TierListAlsoOnType, name: "TierListAlsoOnConnection" },
  { name: "TierListAlsoOnEdge" },
);

export const TierListItemType = builder
  .objectRef<TierListItemDto>("TierListItem")
  .implement({
    description:
      "One ranked entry: an item or a place, at a band (0-5) and a " +
      "sequential position within it.",
    fields: (t) => ({
      id: t.exposeID("id"),
      tierListId: t.exposeID("tierListId"),
      band: t.exposeInt("band"),
      position: t.exposeInt("position"),
      notes: t.exposeString("notes", { nullable: true }),
      entryType: t.field({
        type: TierListEntryTypeEnum,
        resolve: (row) => row.entry.type,
      }),
      item: t.field({
        type: ItemInterface,
        nullable: true,
        description: "Non-null exactly when entryType is not PLACE.",
        // perf-1202 (B5): on a list a signed-in viewer can see, the card
        // comes with the owner's review (`ownerReview`) in one call per row.
        resolve: async (
          row,
          _args,
          context,
        ): Promise<ItemParent | string | null> => {
          if (row.entry.type === "PLACE") return null;
          const key = itemActorId(toItemRef(row.entry));
          const owner = await listOwnerOf(row, context);
          if (owner === null) return key;
          const { card } = await ownerCardOf(context, key, owner);
          const item: ItemParent = { ...card.item, card };
          ItemInterface.getDataloader(context).prime(key, item);
          return item;
        },
      }),
      place: t.field({
        type: PlaceStubType,
        nullable: true,
        description: "Non-null exactly when entryType is PLACE.",
        resolve: (row) =>
          row.entry.type === "PLACE" ? { id: row.entry.id } : null,
      }),
      createdAt: t.expose("createdAt", { type: "DateTime", nullable: true }),
      updatedAt: t.expose("updatedAt", { type: "DateTime", nullable: true }),
      alsoOn: t.field({
        type: TierListAlsoOnConnection,
        description:
          "F-7 (compare's “Also on”): the list owner's other tier lists " +
          "holding this entry, most recently edited first. The owner's alone: " +
          "empty for anyone else, so nobody learns what else they rank.",
        args: t.arg.connectionArgs(),
        resolve: async (row, args, context) =>
          connectionFromPage(
            offsetPage(await alsoOnOf(context, row), toPageArgs(args)),
          ),
      }),
    }),
  });

export const TierListItemConnection = builder.connectionObject(
  { type: TierListItemType, name: "TierListItemConnection" },
  { name: "TierListItemEdge" },
);

/** One batch, N parallel `TierListActor.get` calls (§1.5). C3 feeds it ids. */
const loadTierLists = async (
  keys: readonly string[],
  context: ApiContext,
): Promise<readonly (TierListDto | Error)[]> =>
  await Promise.all(
    keys.map(async (key): Promise<TierListDto | Error> => {
      try {
        return await context.actor(TierListActorDescriptor, key).get();
      } catch (cause) {
        return cause instanceof Error ? cause : new Error(String(cause));
      }
    }),
  );

/** N07: `TierListDto.insightsStatus`, as an enum. */
const TierListInsightsStatusEnum = builder.enumType("TierListInsightsStatus", {
  description:
    "Where a tier list's generated insights stand. NOT_ENOUGH_ENTRIES: too " +
    "few entries to describe. UNAVAILABLE: this deployment has no AI for " +
    "insights. PENDING: asked for, not yet answered (see insightsRetryAt for " +
    "a scheduled refresh). FAILED: the latest attempt failed (see " +
    "insightsFailureReason). READY: aiInsights is current. IDLE: nothing " +
    "generated or asked for yet; the next change asks.",
  values: TIER_LIST_INSIGHTS_STATUSES,
});

/* -------------------------------------------------------------------------- */
/* Edit history (D4)                                                           */
/* -------------------------------------------------------------------------- */

const TierListEditKindEnum = builder.enumType("TierListEditKind", {
  description:
    "What a tier-list edit did: ADD an entry, REMOVE one, or MOVE entries " +
    "(a reorder within a band, or into another band).",
  values: TIER_LIST_EDIT_KINDS,
});

const TierListEditType = builder
  .objectRef<TierListEditDto>("TierListEdit")
  .implement({
    description:
      "One recorded edit to a tier list's entries, as Undo and Redo name it.",
    fields: (t) => ({
      seq: t.exposeInt("seq", {
        description: "Per list, from 1, in the order the edits happened.",
      }),
      kind: t.field({
        type: TierListEditKindEnum,
        resolve: (edit) => edit.kind,
      }),
      entryType: t.field({
        type: TierListEntryTypeEnum,
        nullable: true,
        description:
          "What the edited entry ranks. Null for a reorder that moved " +
          "several entries at once, and for a multi-add.",
        resolve: (edit) => edit.entry?.type ?? null,
      }),
      entryId: t.id({
        nullable: true,
        description: "The item's or place's id (not the row's).",
        resolve: (edit) => edit.entry?.id ?? null,
      }),
      entryName: t.exposeString("entryName", {
        nullable: true,
        description: "Its name as it reads now; null when unreadable.",
      }),
      fromBand: t.exposeInt("fromBand", {
        nullable: true,
        description: "The band it left; null for ADD.",
      }),
      toBand: t.exposeInt("toBand", {
        nullable: true,
        description:
          "The band it landed in; null for REMOVE, and for a multi-add " +
          "whose entries went to more than one band.",
      }),
      entryCount: t.exposeInt("entryCount", {
        description:
          "X16: how many entries the edit added or removed — more than one " +
          "for a multi-add or a list started from your ratings, which Undo " +
          "takes back whole. For a MOVE, the entries that changed place.",
      }),
      at: t.expose("at", { type: "DateTime" }),
    }),
  });

const TierListEditHistoryType = builder
  .objectRef<TierListEditHistoryDto>("TierListEditHistory")
  .implement({
    description:
      "Where a tier list's edit history stands for its owner (D4): the edit " +
      "Undo would take back and the one Redo would put back. The log behind " +
      "it is append-only and kept for the life of the list.",
    fields: (t) => ({
      editCount: t.exposeInt("editCount", {
        description: "Edits recorded so far, undone ones included.",
      }),
      canUndo: t.boolean({ resolve: (history) => history.undo !== null }),
      canRedo: t.boolean({ resolve: (history) => history.redo !== null }),
      undo: t.field({
        type: TierListEditType,
        nullable: true,
        resolve: (history) => history.undo,
      }),
      redo: t.field({
        type: TierListEditType,
        nullable: true,
        resolve: (history) => history.redo,
      }),
    }),
  });

const TierListHistoryStepType = builder
  .objectRef<TierListHistoryStepResult>("TierListHistoryStep")
  .implement({
    description: "What an Undo or Redo did, and where the history stands now.",
    fields: (t) => ({
      applied: t.field({
        type: TierListEditType,
        resolve: (step) => step.applied,
      }),
      history: t.field({
        type: TierListEditHistoryType,
        resolve: (step) => step.history,
      }),
    }),
  });

/** Kept apart from `.implement()`, whose result no longer carries the loader. */
const TierListLoadable = builder.loadableObjectRef<TierListDto, string>(
  "TierList",
  {
    load: loadTierLists,
    toKey: (tierList) => tierList.id,
  },
);

export const TierListType = TierListLoadable.implement({
  description:
    "A ranked list of items and/or places. Visible when PUBLIC, or " +
    "FRIENDS and you are a friend of its creator, or you are its creator " +
    "— there is no co-owner concept here, unlike Cellar.",
  fields: (t) => ({
    id: t.exposeID("id"),
    name: t.exposeString("name"),
    description: t.exposeString("description", { nullable: true }),
    createdById: t.exposeID("createdById"),
    privacy: t.field({
      type: PermissionTypeEnum,
      resolve: (tierList) => tierList.privacy,
    }),
    listType: t.exposeString("listType", {
      description:
        "`tier_lists.list_type` — free text, settable only at creation.",
    }),
    itemCount: t.exposeInt("itemCount"),
    bandCounts: t.exposeIntList("bandCounts", {
      description:
        "F-85: entries per band, indexed by band — `[0]` the bottom band, " +
        "`[5]` the top — always six long, and adding up to `itemCount` " +
        "however many entries the list holds (past any page of `items`).",
    }),
    aiInsights: t.field({
      type: "JSON",
      nullable: true,
      description: "`generateInsights`'s output. Null until first generated.",
      resolve: (tierList) => tierList.aiInsights,
    }),
    insightsGeneratedAt: t.expose("insightsGeneratedAt", {
      type: "DateTime",
      nullable: true,
    }),
    insightsStatus: t.field({
      type: TierListInsightsStatusEnum,
      description:
        "Where the generated insights stand (N07). Render this; do not " +
        'infer "generating" from a null `aiInsights`.',
      resolve: (tierList) => tierList.insightsStatus,
    }),
    insightsFailureReason: t.field({
      type: ActorErrorReasonEnum,
      nullable: true,
      description:
        "Why the latest attempt failed, when `insightsStatus` is FAILED " +
        "and the failure carried a reason.",
      resolve: (tierList) => tierList.insightsFailureReason,
    }),
    insightsRetryAt: t.expose("insightsRetryAt", {
      type: "DateTime",
      nullable: true,
      description:
        "When the next attempt can or will happen: a budget window on " +
        "FAILED, or the end of the once-a-day refresh limit on PENDING.",
    }),
    contentUpdatedAt: t.expose("contentUpdatedAt", { type: "DateTime" }),
    createdAt: t.expose("createdAt", { type: "DateTime", nullable: true }),
    updatedAt: t.expose("updatedAt", { type: "DateTime", nullable: true }),

    editHistory: t.field({
      type: TierListEditHistoryType,
      nullable: true,
      description:
        "D4: Undo / Redo for the list's owner. Null for anyone else who " +
        "may see the list — the history is the owner's tool.",
      resolve: async (tierList, _args, context) =>
        await context.actor(TierListActorDescriptor, tierList.id).editHistory(),
    }),

    items: t.field({
      type: TierListItemConnection,
      description: "Every ranked entry, `band desc, position asc`.",
      args: {
        ...t.arg.connectionArgs(),
        offset: t.arg.int({
          required: false,
          description: OFFSET_ARG_DESCRIPTION,
        }),
      },
      resolve: async (tierList, args, context) =>
        connectionFromPage(
          await context
            .actor(TierListActorDescriptor, tierList.id)
            .items(toPageArgs(args)),
        ),
    }),
  }),
});

/**
 * The list owner a row's `item` and `ownerReview` are read against, through
 * the list's loader: one `get` per list per request, however many rows ask,
 * and `canSeeTierList` applied again. `null` for an anonymous viewer (who
 * gets no owner review) and for a list this viewer cannot load.
 */
const listOwnerOf = async (
  row: TierListItemDto,
  context: ApiContext,
): Promise<string | null> => {
  if (context.ctx.viewerId === null) return null;
  const list = await TierListLoadable.getDataloader(context)
    .load(row.tierListId)
    .catch(() => null);
  return list?.createdById ?? null;
};

/**
 * perf-1202 (B5): one `ItemActor.cardWithReviewBy` per (item, list owner)
 * per request, shared by `TierListItem.item` and `TierListItem.ownerReview`,
 * so a ranked row costs one actor call where it cost `card` plus `reviewBy`.
 * Request-scoped (L1).
 */
const ownerCardsByRequest = new WeakMap<
  ApiContext,
  DataLoader<string, ItemCardWithReviewDto>
>();

const ownerCardOf = (
  context: ApiContext,
  itemKey: string,
  ownerId: string,
): Promise<ItemCardWithReviewDto> => {
  let loader = ownerCardsByRequest.get(context);
  if (loader === undefined) {
    loader = new DataLoader<string, ItemCardWithReviewDto>(async (keys) => {
      const settled = await Promise.allSettled(
        keys.map((key) => {
          const [item = "", owner = ""] = key.split("|");
          return context
            .actor(ItemActorDescriptor, item)
            .cardWithReviewBy(owner);
        }),
      );
      return settled.map((one) =>
        one.status === "fulfilled"
          ? one.value
          : one.reason instanceof Error
            ? one.reason
            : new Error(String(one.reason)),
      );
    });
    ownerCardsByRequest.set(context, loader);
  }
  return loader.load(`${itemKey}|${ownerId}`);
};

/**
 * F-7: one `TierListActor.alsoOn` per list per request, shared by every row's
 * `alsoOn`. Request-scoped (L1).
 */
const alsoOnByRequest = new WeakMap<
  ApiContext,
  Map<string, Promise<readonly TierListAlsoOnDto[]>>
>();

const alsoOnOf = async (
  context: ApiContext,
  row: TierListItemDto,
): Promise<readonly TierListAlsoOnDto[]> => {
  if (context.ctx.viewerId === null) return [];
  let byList = alsoOnByRequest.get(context);
  if (byList === undefined) {
    byList = new Map();
    alsoOnByRequest.set(context, byList);
  }
  let pending = byList.get(row.tierListId);
  if (pending === undefined) {
    pending = context.actor(TierListActorDescriptor, row.tierListId).alsoOn();
    byList.set(row.tierListId, pending);
  }
  return (await pending).filter((one) => one.tierListItemId === row.id);
};

/**
 * X23, after `TierListType` because it reads the list through that type's
 * loader — declared inside `TierListItem`'s own fields, the two types'
 * inference would chase each other.
 */
builder.objectField(TierListItemType, "ownerReview", (t) =>
  t.field({
    type: ItemReviewType,
    nullable: true,
    description:
      "X23: the list owner's own newest review of this entry's item — " +
      "the verdict a ranked row should show on someone else's list, " +
      "where `item.myReview` is only yours. Reviews are readable by any " +
      "signed-in viewer, so this widens nothing. Null for a PLACE entry " +
      "(a place rating is private to the person who gave it), for an " +
      "anonymous viewer, and when the owner has not reviewed it.",
    resolve: async (row, _args, context) => {
      if (row.entry.type === "PLACE" || context.ctx.viewerId === null) {
        return null;
      }
      const owner = await listOwnerOf(row, context);
      if (owner === null) return null;
      // The same call `item` makes for this row (perf-1202 B5).
      const { review } = await ownerCardOf(
        context,
        itemActorId(toItemRef(row.entry)),
        owner,
      );
      return review;
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* X16 — adding without typing, and what to try next                          */
/* -------------------------------------------------------------------------- */

const TierListSuggestionType = builder
  .objectRef<TierListSuggestionDto>("TierListSuggestion")
  .implement({
    description:
      "One row of Add entry's sections, with the facts that say why it is " +
      "there. Exactly one of `item` and `place` is set, by `entryType`.",
    fields: (t) => ({
      section: t.field({
        type: TierListSuggestionSectionEnum,
        resolve: (row) => row.section,
      }),
      entryType: t.field({
        type: TierListEntryTypeEnum,
        resolve: (row) => row.entry.type,
      }),
      item: t.field({
        type: ItemInterface,
        nullable: true,
        resolve: (row) =>
          row.entry.type === "PLACE" ? null : itemActorId(toItemRef(row.entry)),
      }),
      place: t.field({
        type: PlaceStubType,
        nullable: true,
        resolve: (row) =>
          row.entry.type === "PLACE" ? { id: row.entry.id } : null,
      }),
      myScore: t.exposeFloat("myScore", {
        nullable: true,
        description:
          "Your verdict, which picks the band it lands in: your newest " +
          "review's score (a place: your rating), else your newest scored " +
          "drink log's.",
      }),
      cellarName: t.exposeString("cellarName", {
        nullable: true,
        description: "IN_CELLARS: the cellar you touched it in most recently.",
      }),
      bottleCount: t.exposeInt("bottleCount", {
        nullable: true,
        description: "IN_CELLARS: bottles of it not finished.",
      }),
      logCount: t.exposeInt("logCount", {
        nullable: true,
        description: "TASTED: your drink logs of it (at it, for a place).",
      }),
      lastTastedAt: t.expose("lastTastedAt", {
        type: "DateTime",
        nullable: true,
        description: "TASTED: when you last rated, logged or visited it.",
      }),
      friend: t.field({
        type: UserProfileType,
        nullable: true,
        description:
          "FRIENDS_RANKED: the friend who ranked it highest (newest list on " +
          "a tie).",
        resolve: (row) => row.friendId,
      }),
      friendBand: t.exposeInt("friendBand", {
        nullable: true,
        description: "FRIENDS_RANKED: that friend's band for it.",
      }),
      friendCount: t.exposeInt("friendCount", {
        nullable: true,
        description: "FRIENDS_RANKED: how many friends rank it.",
      }),
    }),
  });

const TierListTryNextType = builder
  .objectRef<TierListTryNextDto>("TierListTryNext")
  .implement({
    description:
      "X16: one card of Try this next, with the fact that put it there. " +
      "Exactly one of `item` and `place` is set, by `entryType`.",
    fields: (t) => ({
      reason: t.field({
        type: TierListTryNextReasonEnum,
        resolve: (row) => row.reason,
      }),
      entryType: t.field({
        type: TierListEntryTypeEnum,
        resolve: (row) => row.entry.type,
      }),
      item: t.field({
        type: ItemInterface,
        nullable: true,
        resolve: (row) =>
          row.entry.type === "PLACE" ? null : itemActorId(toItemRef(row.entry)),
      }),
      place: t.field({
        type: PlaceStubType,
        nullable: true,
        resolve: (row) =>
          row.entry.type === "PLACE" ? { id: row.entry.id } : null,
      }),
      friend: t.field({
        type: UserProfileType,
        nullable: true,
        description: "FRIEND_RANKED: who ranked it highest.",
        resolve: (row) => row.friendId,
      }),
      friendBand: t.exposeInt("friendBand", {
        nullable: true,
        description: "FRIEND_RANKED: their band for it (4 or 5).",
      }),
      friendCount: t.exposeInt("friendCount", {
        nullable: true,
        description: "FRIEND_RANKED: friends who rank it that high.",
      }),
      likeName: t.exposeString("likeName", {
        nullable: true,
        description: "LIKE_TOP / LIKE_LOVED: the entry it is like, by name.",
      }),
      likeBand: t.exposeInt("likeBand", {
        nullable: true,
        description: "LIKE_TOP: that entry's band on this list.",
      }),
    }),
  });

const TierListTemplateType = builder
  .objectRef<TierListTemplateDto>("TierListTemplate")
  .implement({
    description:
      "X16: what a list started from your ratings would hold, per type.",
    fields: (t) => ({
      listType: t.exposeString("listType", {
        description: "The `listType` to create it with.",
      }),
      entryType: t.field({
        type: TierListEntryTypeEnum,
        resolve: (row) => row.entryType,
      }),
      ratedCount: t.exposeInt("ratedCount", {
        description:
          "Distinct items you reviewed, or places you rated, of this type.",
      }),
    }),
  });

const TierListSuggestionConnection = builder.connectionObject(
  { type: TierListSuggestionType, name: "TierListSuggestionConnection" },
  { name: "TierListSuggestionEdge" },
);

const TierListTryNextConnection = builder.connectionObject(
  { type: TierListTryNextType, name: "TierListTryNextConnection" },
  { name: "TierListTryNextEdge" },
);

const TierListTemplateConnection = builder.connectionObject(
  { type: TierListTemplateType, name: "TierListTemplateConnection" },
  { name: "TierListTemplateEdge" },
);

const AddTierListItemsPayloadType = builder
  .objectRef<AddTierListItemsResult>("AddTierListItemsPayload")
  .implement({
    description: "X16's multi-add: what went on, as one edit.",
    fields: (t) => ({
      added: t.field({
        type: TierListItemConnection,
        description: `The rows added, in the order asked; at most ${MAX_BATCH_ADD}.`,
        args: t.arg.connectionArgs(),
        resolve: (payload, args) =>
          connectionFromPage(offsetPage(payload.added, toPageArgs(args))),
      }),
      skippedCount: t.int({
        description:
          "Entries not added: already on the list, named twice, or no " +
          "longer readable.",
        resolve: (payload) => payload.skipped,
      }),
      seq: t.exposeInt("seq", {
        nullable: true,
        description:
          "The ADD edit's own seq, to undo exactly this add " +
          "(`undoTierListEdit`'s expectedSeq). Null when it recorded none.",
      }),
    }),
  });

builder.objectFields(TierListType, (t) => ({
  addSuggestions: t.field({
    type: TierListSuggestionConnection,
    description:
      "X16: Add entry's sections for the list's own type — In your cellars, " +
      "Tasted (not ranked), Friends ranked — in that order, none of them on " +
      `it already, at most ${SUGGESTIONS_PER_SECTION} a section. The ` +
      "owner's alone: empty for anyone else.",
    args: t.arg.connectionArgs(),
    resolve: async (tierList, args, context) =>
      connectionFromPage(
        offsetPage(
          await context
            .actor(TierListActorDescriptor, tierList.id)
            .addSuggestions(),
          toPageArgs(args),
        ),
      ),
  }),
  tryNext: t.field({
    type: TierListTryNextConnection,
    description:
      "X16: Try this next, for you — entries of the list's type you have " +
      "not had, each with the fact that put it there, at most " +
      `${TRY_NEXT_LIMIT * 2} (\`first\`, default ${TRY_NEXT_LIMIT}). No ` +
      "model call; empty rather than padded.",
    args: t.arg.connectionArgs(),
    resolve: async (tierList, args, context) => {
      const limit = Math.min(args.first ?? TRY_NEXT_LIMIT, TRY_NEXT_LIMIT * 2);
      return connectionFromPage(
        offsetPage(
          await context
            .actor(TierListActorDescriptor, tierList.id)
            .tryNext(limit),
          toPageArgs(args),
        ),
      );
    },
  }),
}));

builder.objectField(Viewer, "tierListTemplates", (t) =>
  t.field({
    type: TierListTemplateConnection,
    description:
      "X16: for each of the seven list types, how many of them you have " +
      "rated — what `createTierList(startFrom: RATINGS)` would start with.",
    args: t.arg.connectionArgs(),
    resolve: async (viewer, args, context) =>
      connectionFromPage(
        offsetPage(
          await context
            .actor(
              TierListsCollectionActorDescriptor,
              viewerCollectionActorId(viewer.id),
            )
            .templates(),
          toPageArgs(args),
        ),
      ),
  }),
);

const DeletedTierListType = builder
  .objectRef<DeletedTierList>("DeletedTierList")
  .implement({
    description: "The id of a tier list that is gone.",
    fields: (t) => ({ id: t.exposeID("id") }),
  });

const RemovedTierListItemType = builder
  .objectRef<RemovedTierListItem>("RemovedTierListItem")
  .implement({
    description:
      "The id of a tier-list item that is gone, and the seq of the REMOVE " +
      "edit that took it (H5-187), to undo it without re-reading the log.",
    fields: (t) => ({ id: t.exposeID("id"), seq: t.exposeInt("seq") }),
  });

type ReorderBandPayload = {
  readonly band: number;
  readonly items: readonly TierListItemDto[];
  readonly seq: number | null;
};

const ReorderBandPayloadType = builder
  .objectRef<ReorderBandPayload>("ReorderBandPayload")
  .implement({
    description:
      "One band's items after a reorder, renumbered to clean sequential " +
      "positions. A band that lost a member to a cross-band move is " +
      "renumbered too, in the same call, but is not itself returned here — " +
      "read it back through `TierList.items` if you need to show it.",
    fields: (t) => ({
      band: t.exposeInt("band"),
      seq: t.exposeInt("seq", {
        nullable: true,
        description:
          "The MOVE edit's own seq, to undo exactly this move " +
          "(`undoTierListEdit`'s expectedSeq). Null when nothing moved.",
      }),
      items: t.field({
        type: TierListItemConnection,
        args: t.arg.connectionArgs(),
        resolve: (payload, args) =>
          connectionFromPage(offsetPage(payload.items, toPageArgs(args))),
      }),
    }),
  });

/* -------------------------------------------------------------------------- */
/* Inputs                                                                      */
/* -------------------------------------------------------------------------- */

const TierListEntryRefInput = builder.inputType("TierListEntryRefInput", {
  description: "A typed reference to whatever a tier list ranks.",
  fields: (t) => ({
    type: t.field({ type: TierListEntryTypeEnum, required: true }),
    id: t.id({ required: true }),
  }),
});

const CreateTierListInput = builder.inputType("CreateTierListInput", {
  fields: (t) => ({
    name: t.string({ required: true }),
    description: t.string({ required: false }),
    privacy: t.field({ type: PermissionTypeEnum, required: false }),
    listType: t.string({
      required: false,
      description: "Defaults to `'place'`. Settable only at creation.",
    }),
    startFrom: t.field({
      type: TierListStartEnum,
      required: false,
      description:
        "X16: RATINGS starts the list pre-banded with everything of its " +
        "type you have rated, each in the band your rating gives it, best " +
        `first, at most ${MAX_BATCH_ADD} — one edit, which one Undo takes ` +
        "back. Omitted or EMPTY: an empty list.",
    }),
  }),
});

const UpdateTierListInput = builder.inputType("UpdateTierListInput", {
  description: "Only the fields you pass are written. Creator only.",
  fields: (t) => ({
    name: t.string({ required: false }),
    description: t.string({ required: false }),
    privacy: t.field({ type: PermissionTypeEnum, required: false }),
  }),
});

const AddTierListItemInput = builder.inputType("AddTierListItemInput", {
  fields: (t) => ({
    entry: t.field({ type: TierListEntryRefInput, required: true }),
    band: t.int({ required: false, description: "Defaults to 0." }),
    position: t.int({
      required: false,
      description:
        "M7: with `band`, insert at this index of the band (0 is its top, " +
        "its length its end) and move the rest down one, as one history " +
        "edit. Without it the entry is appended. `addTierListItem` only; " +
        "`addTierListItems` refuses it.",
    }),
    notes: t.string({ required: false }),
    tierListItemId: t.id({
      required: false,
      description:
        "Mint it yourself to make the call idempotent (§8.4); otherwise " +
        "the server does.",
    }),
  }),
});

const AddTierListItemsInput = builder.inputType("AddTierListItemsInput", {
  fields: (t) => ({
    entries: t.field({
      type: [AddTierListItemInput],
      required: true,
      description: `1 to ${MAX_BATCH_ADD} entries, each appended to its band in order.`,
    }),
  }),
});

/* -------------------------------------------------------------------------- */
/* Argument marshalling                                                        */
/* -------------------------------------------------------------------------- */

const toEntryRef = (input: {
  type: TierListEntryType;
  id: string;
}): TierListEntryRef => ({ type: input.type, id: String(input.id) });

const toCreateInput = (input: {
  name: string;
  description?: string | null;
  privacy?: PermissionType | null;
  listType?: string | null;
  startFrom?: (typeof TIER_LIST_STARTS)[number] | null;
}): CreateTierListInputType => ({
  name: input.name,
  description: input.description ?? null,
  ...(present(input.privacy) ? { privacy: input.privacy } : {}),
  ...(present(input.listType) ? { listType: input.listType } : {}),
  ...(present(input.startFrom) ? { startFrom: input.startFrom } : {}),
});

const UPDATE_TIER_LIST = {
  name: "keep",
  description: "clearable",
  privacy: "keep",
} satisfies PatchPolicy<typeof UpdateTierListInput.$inferInput>;

const toAddItemInput = (input: {
  entry: { type: TierListEntryType; id: string };
  band?: number | null;
  position?: number | null;
  notes?: string | null;
  tierListItemId?: string | null;
}): AddTierListItemInputType => ({
  entry: toEntryRef(input.entry),
  ...(present(input.band) ? { band: input.band } : {}),
  ...(present(input.position) ? { position: input.position } : {}),
  notes: input.notes ?? null,
  ...(present(input.tierListItemId)
    ? { tierListItemId: String(input.tierListItemId) }
    : {}),
});

/* -------------------------------------------------------------------------- */
/* Root fields                                                                 */
/* -------------------------------------------------------------------------- */

builder.queryField("tierList", (t) =>
  t.field({
    type: TierListType,
    description:
      "One tier list by id. `NotFoundError` covers both 'no such list' and " +
      "'not yours to see' (§1.6).",
    errors: {},
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(TierListActorDescriptor, String(args.id)).get(),
  }),
);

export const TierListConnection = builder.connectionObject(
  { type: TierListType, name: "TierListConnection" },
  { name: "TierListEdge" },
);

builder.queryField("myTierLists", (t) =>
  t.field({
    type: TierListConnection,
    description:
      "`/tier-lists` — every tier list the viewer may see, most recently " +
      "changed first (C3's `TierListsCollectionActor`, §2.2). Ids from the " +
      "collection, hydrated by the `TierList` DataLoader (§1.5). The " +
      "visibility rule is `canSeeTierList`, the same one `TierListActor` and " +
      "the map's tier-list filter use. `section` narrows to one part of " +
      "that set — Yours, From friends or Discover (decision D2).",
    args: {
      ...t.arg.connectionArgs(),
      section: t.arg({
        type: CollectionSectionEnum,
        required: false,
        description:
          "Omit for every visible tier list; `MINE` for the viewer's own only.",
      }),
    },
    errors: {},
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null) {
        throw new ForbiddenError("sign in to see tier lists");
      }
      return connectionFromPage(
        await context
          .actor(
            TierListsCollectionActorDescriptor,
            viewerCollectionActorId(viewerId),
          )
          .list(toPageArgs(args), args.section ?? null),
      );
    },
  }),
);

builder.mutationField("createTierList", (t) =>
  t.field({
    type: TierListType,
    description:
      "Creates a tier list. The id is minted here and the actor addressed " +
      "by it before any row exists — the provisional-id pattern every " +
      "`create` uses.",
    errors: {},
    args: { input: t.arg({ type: CreateTierListInput, required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, randomUUID())
        .create(toCreateInput(args.input)),
  }),
);

builder.mutationField("cloneTierList", (t) =>
  t.field({
    type: TierListType,
    description:
      "L03: copies a tier list you may see into a new PRIVATE list of " +
      "yours — the entries in band and order, not the notes. A list you " +
      "may not see answers NotFound, like a missing one. Undo is " +
      "`deleteTierList` on the copy.",
    errors: {},
    args: {
      sourceTierListId: t.arg.id({ required: true }),
      name: t.arg.string({ required: false }),
    },
    resolve: (_root, args, context) =>
      context.actor(TierListActorDescriptor, randomUUID()).clone({
        sourceTierListId: String(args.sourceTierListId),
        name: args.name ?? null,
      }),
  }),
);

builder.mutationField("updateTierList", (t) =>
  t.field({
    type: TierListType,
    description:
      "Header fields only — name, description, privacy. Creator only.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      input: t.arg({ type: UpdateTierListInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .update(
          patch(args.input, UPDATE_TIER_LIST) satisfies UpdateTierListInputType,
        ),
  }),
);

builder.mutationField("deleteTierList", (t) =>
  t.field({
    type: DeletedTierListType,
    description: "Creator only. Cascades its items in one statement.",
    errors: {},
    args: { tierListId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(TierListActorDescriptor, String(args.tierListId)).delete(),
  }),
);

builder.mutationField("addTierListItem", (t) =>
  t.field({
    type: TierListItemType,
    description:
      "Appends to the end of the given band (position computed in-turn, " +
      "no read-modify-write race), or with `position` inserts there (M7). " +
      "Refuses a duplicate entry.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      input: t.arg({ type: AddTierListItemInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .addItem(toAddItemInput(args.input)),
  }),
);

builder.mutationField("addTierListItems", (t) =>
  t.field({
    type: AddTierListItemsPayloadType,
    description:
      "X16's multi-add: several entries in one transaction and one history " +
      "edit, so one Undo takes them all back. Entries already on the list, " +
      "named twice or unreadable are skipped and counted, not refused.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      input: t.arg({ type: AddTierListItemsInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .addItems(args.input.entries.map(toAddItemInput)),
  }),
);

builder.mutationField("removeTierListItem", (t) =>
  t.field({
    type: RemovedTierListItemType,
    description: "Removes the entry and renumbers the rest of its band.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      tierListItemId: t.arg.id({ required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .removeItem(String(args.tierListItemId)),
  }),
);

builder.mutationField("reorderTierListBand", (t) =>
  t.field({
    type: ReorderBandPayloadType,
    description:
      "orderedIds is the complete post-reorder membership of `band`, in " +
      "order. An id not currently in `band` is moved into it — a cross-band " +
      "drag is one call, and the band it moved out of is renumbered too, " +
      "in the same transaction. movedId, when given, names the row the " +
      "caller moved, and only that row moves: orderedIds then says where it " +
      "goes among its neighbours, and every other row stays where it is " +
      "now, so a move made meanwhile on another device is kept. It must be " +
      "one of orderedIds.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      band: t.arg.int({ required: true }),
      orderedIds: t.arg.idList({ required: true }),
      movedId: t.arg.id({ required: false }),
    },
    resolve: async (_root, args, context): Promise<ReorderBandPayload> => {
      const orderedIds = args.orderedIds.map(String);
      const movedId =
        args.movedId === null || args.movedId === undefined
          ? undefined
          : String(args.movedId);
      // A name the call doesn't place is no subject; the actor guesses.
      const { items, seq } = await context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .reorderBand(
          args.band,
          orderedIds,
          ...(movedId !== undefined && orderedIds.includes(movedId)
            ? [movedId]
            : []),
        );
      return { band: args.band, items, seq };
    },
  }),
);

builder.mutationField("undoTierListEdit", (t) =>
  t.field({
    type: TierListHistoryStepType,
    description:
      "D4: takes back the latest edit not already undone (an add, a " +
      "removal, a move) and records that in the list's append-only history. " +
      "Creator only. `expectedSeq` is the `editHistory.undo.seq` the caller " +
      "showed: if anything else is on top (the list changed in another tab, " +
      "or there is nothing left to undo) it is a `ConflictError` with reason " +
      "TIER_LIST_HISTORY_MOVED and nothing is written.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      expectedSeq: t.arg.int({
        required: true,
        description: "The `seq` of the edit to take back.",
      }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .undo(args.expectedSeq),
  }),
);

builder.mutationField("redoTierListEdit", (t) =>
  t.field({
    type: TierListHistoryStepType,
    description:
      "D4: puts back the latest undone edit. A new edit after an undo " +
      "clears what Redo can put back. Creator only. `expectedSeq` is the " +
      "`editHistory.redo.seq` the caller showed; anything else on top is a " +
      "`ConflictError` with reason TIER_LIST_HISTORY_MOVED, and no write.",
    errors: {},
    args: {
      tierListId: t.arg.id({ required: true }),
      expectedSeq: t.arg.int({
        required: true,
        description: "The `seq` of the undone edit to put back.",
      }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .redo(args.expectedSeq),
  }),
);

builder.mutationField("requestTierListInsights", (t) =>
  t.field({
    type: TierListType,
    description:
      "SV-A (L12): write this list's Insights now. The client sends it when " +
      "it sees `insightsStatus: IDLE` on a list of 3+ entries the viewer " +
      "owns; a read never writes. Idempotent: from any other status (too few " +
      "entries, pending, failed, ready, no provider) it changes nothing and " +
      "returns the list as it is. Creator only. The generation counts " +
      "against the viewer's `ai_model/tier_list_insights` allowance " +
      "(`myAiQuota`); a refusal shows as FAILED with reason USER_CAP and " +
      "`insightsRetryAt` at the reset.",
    errors: {},
    args: { tierListId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .requestInsights(),
  }),
);

builder.mutationField("rewriteTierListInsights", (t) =>
  t.field({
    type: TierListType,
    description:
      'F-86: "Rewrite" — write this list\'s Insights afresh once they are ' +
      "READY, without waiting out the once-a-day throttle. Creator only. From " +
      "any other status it changes nothing and returns the list as it is. The " +
      "list reads PENDING until the new write lands. The generation counts " +
      "against the viewer's `ai_model/tier_list_insights` allowance " +
      "(`myAiQuota`); a refusal shows as FAILED with reason USER_CAP.",
    errors: {},
    args: { tierListId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(TierListActorDescriptor, String(args.tierListId))
        .rewriteInsights(),
  }),
);
