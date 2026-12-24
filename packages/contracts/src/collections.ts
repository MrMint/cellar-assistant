/**
 * Collection actors (migration plan §2.2; workstream C3).
 *
 * The category §1.1 describes in one line — *writes nothing, reads any table
 * directly via Drizzle, keyed by viewer id or a scope id, cache: none or
 * short-lived* — and the category §1.5 gives its one real design rule to:
 *
 * > Collection actors return **either ids or full projections, declared per
 * > method** in the contract. Ids for owned lists whose entity actors are cheap
 * > and likely warm; projections for high-cardinality catalog lists (map, item
 * > search, brand index). Pothos resolves ids through a DataLoader that batches
 * > into parallel entity-actor calls.
 *
 * **This file is where that declaration lives.** Every method below is marked
 * `ids` or `projection` in its JSDoc, with the reason, and the reason is always
 * one of exactly three:
 *
 * | Answer | When |
 * |---|---|
 * | **ids** | the row has an entity actor of its own, cheap and likely warm, and the client asks for far more of the entity than this list holds |
 * | **projection** | the list is a high-cardinality catalog, or the row has **no entity actor at all** |
 *
 * The second half of the projection case is not in §2.2 and is the more common
 * one here: a `check_ins` row is owned by `CellarActor`, which is keyed by
 * *cellar*, and a `item_match_suggestions` row is owned by `MenuScanActor`,
 * which is keyed by *scan*. Neither is addressable by its own id, so "return
 * ids" is not a thing that could be implemented — see `CheckInsCollection` and
 * `MatchSuggestionsCollection` below.
 *
 * ## Every list here is keyset-paged, and nothing is held between turns
 *
 * §1.1's cache column offers "none, or short-lived", and §1.3 (added by B6
 * after it failed in production) says an actor may cache only the tables it
 * *writes*. A collection actor writes nothing, so the honest reading of the two
 * together is **none**, and that is what these are: each method issues one
 * query with `limit(first + 1)` and an ordering key, and returns
 * `keysetPage(...)`. `page.ts` names this exact split — "`keysetPage` — rows
 * fetched from Postgres with `limit(first + 1)` and an ordering key. This is
 * what entity and collection actors do."
 *
 * Two things follow, and both are load-bearing:
 *
 *  1. **There is no unbounded read.** A search or view actor can page an
 *     in-memory buffer because its SQL caps at 50–500 rows. `/brands` and
 *     `/recipes` are open-ended catalogs with no such cap, so an offset cursor
 *     over a materialised list would either truncate the catalog or read all of
 *     it. Keyset paging has neither failure mode.
 *  2. **§1.5's "authorize on every turn, before the cache" is satisfied by
 *     construction.** There is no cache to serve a later, unchecked caller
 *     from — the bug C1 shipped (a warm activation answering an anonymous
 *     request) has nowhere to live. The check still runs first on every turn;
 *     `services/actors/src/lib/collection-actor-base.ts` is where.
 *
 * ## Keyed by the viewer is not the same as authorized as the viewer
 *
 * C2 learned this for view actors and it is identical here: Dapr will route
 * viewer B's request to `FavoritesCollectionActor(A)` without complaint. Seven
 * of these nine are keyed by the viewer, and every one of them refuses a call
 * whose `ctx.viewerId` is not its own key, on every turn, before anything else.
 * The two catalog collections are keyed by a hash of their filter instead, and
 * refuse an input that does not hash to their key — the same reason
 * `SearchActorBase` does it, so an activation shared across viewers cannot be
 * handed a different scope than the one it is addressed as.
 *
 * ## Why the two catalog collections are not singletons
 *
 * §2.2 writes them `RecipeGroupsCollectionActor()` and
 * `BrandsCollectionActor()` — no key. §1.5 warns against exactly that:
 *
 * > Reference and other singleton read actors are a serialization point: Dapr
 * > runs one turn at a time per actor id. Key read-only actors by something
 * > with cardinality, and reserve true singletons for things that *should*
 * > serialize.
 *
 * `/brands` and `/recipes` should not serialize — nothing about them needs a
 * global order. So both are keyed by `searchHash` of their (non-pagination)
 * filter, which gives one activation per distinct filter instead of one for the
 * whole app.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { BrandDto } from "./brand.ts";
import type {
  CellarItemDto,
  ItemTypeCountsDto,
  ViewerItemGroupPage,
  ViewerItemGroupsArgs,
} from "./cellars.ts";
import type { ItemCheckInDto } from "./check-ins.ts";
import type { Ctx } from "./ctx.ts";
import type { DrinkTonightArgs, DrinkTonightDto } from "./drink-tonight.ts";
import type {
  BrandType,
  FriendRequestStatus,
  RecipeCategory,
} from "./enums.ts";
import { ValidationError } from "./errors.ts";
import type {
  ItemBrandDto,
  ItemRef,
  ItemReviewDto,
  ItemType,
} from "./items.ts";
import type { MatchSuggestionDto, MenuLineContextDto } from "./menu-scans.ts";
import type { CappedList, Page, PageArgs } from "./page.ts";
import type { PlaceBrandDto, PlaceMenuItemDto } from "./places.ts";
import type { RecipeGroupDto, RecipeIngredientDto } from "./recipes.ts";
import { searchHash } from "./search.ts";
import type {
  TierListEntryRef,
  TierListItemDto,
  TierListTemplateDto,
} from "./tier-lists.ts";

/* -------------------------------------------------------------------------- */
/* Keys                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * A viewer-keyed collection actor's id **is** the viewer id (§1.1).
 *
 * Trivial, and deliberately still a function, for the same reason
 * `mapActorId` is: `services/api` must not concatenate an actor id by hand, and one
 * builder is what lets the actor assert `this.key === ctx.viewerId` without the
 * two sides drifting. An anonymous viewer has no collection actor to address,
 * so the argument is non-nullable and the refusal happens in the resolver,
 * before addressing.
 */
export const viewerCollectionActorId = (viewerId: string): string => viewerId;

/* -------------------------------------------------------------------------- */
/* Sections — Yours / From friends / Discover (decision D2, roadmap X11)       */
/* -------------------------------------------------------------------------- */

/**
 * Which part of a viewer's visible set a `/cellars` or `/tier-lists` page
 * asks for (D2: "Yours · From friends · Discover"). The three are a
 * **partition** of what `canSee` admits, so asking for each in turn lists
 * every visible row exactly once:
 *
 * | section    | rows                                                        |
 * |------------|-------------------------------------------------------------|
 * | `MINE`     | ones the viewer created (or, for a cellar, co-owns)         |
 * | `FRIENDS`  | not the viewer's; created by a friend; PUBLIC or FRIENDS    |
 * | `DISCOVER` | not the viewer's; created by someone who is not a friend; PUBLIC |
 *
 * Each section is still `and`ed with the visibility clause, so a section can
 * only ever narrow what the viewer may see. The privacy conditions are
 * written out rather than left to that clause so the partition holds for an
 * admin too, whose visibility clause is `true`: an admin's Discover is other
 * people's PUBLIC rows, not every private cellar in the database.
 *
 * Omitting the section keeps the old behaviour — the whole visible set — for
 * any caller that wants "anything the viewer can see". (The client's own
 * pickers — add to cellar, add to tier list — ask for `MINE`.) A stranger's
 * PUBLIC row is never in `MINE`.
 */
export const COLLECTION_SECTIONS = ["MINE", "FRIENDS", "DISCOVER"] as const;

export type CollectionSection = (typeof COLLECTION_SECTIONS)[number];

export const isCollectionSection = (
  value: unknown,
): value is CollectionSection =>
  typeof value === "string" &&
  (COLLECTION_SECTIONS as readonly string[]).includes(value);

/**
 * One activation of `CellarsCollectionActor` per section, `<viewerId>.<SECTION>`.
 * `/cellars` asks for its three sections in parallel, and under the viewer's
 * one id they would run one turn after another; the actor holds no state, so
 * each section may have its own. The actor's `requireKey` accepts exactly
 * these keys, for that viewer only — both sides build them here so the format
 * cannot drift.
 */
export const cellarsSectionActorId = (
  viewerId: string,
  section: CollectionSection,
): string => `${viewerId}.${section}`;

/* -------------------------------------------------------------------------- */
/* CellarsCollectionActor(viewerId) — /cellars                                 */
/* -------------------------------------------------------------------------- */

/**
 * `CellarsCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * §2.2: *"`/cellars`: mine, co-owned, friends' visible — ids"*.
 *
 * **`list` returns ids.** A cellar has an entity actor keyed by exactly this
 * id, `CellarActor.get` is a cached-aggregate read, and the `/cellars` card
 * wants the header plus an item count that only that actor computes. So the
 * page is a list of uuids and `services/api` fans them out through the `Cellar`
 * DataLoader — §1.5's canonical shape.
 *
 * ## What "visible" means here, and where it differs from §2.2
 *
 * The set is `canSeeCellar` over `cellars`, which is the four-branch rule and
 * therefore a **superset** of §2.2's three groups: it also contains a
 * stranger's PUBLIC cellar. That is deliberate: a signed-in user sees
 * `privacy = PUBLIC OR (privacy = FRIENDS AND friend-of-creator) OR
 * created_by_id = viewer OR co_owner = viewer`, and `/cellars` renders that
 * filter unmodified. Narrowing it is a product decision for D2, not a security
 * one; dropping cellars a user can see today would read as a bug.
 */
export type CellarsCollectionActorInterface = {
  /**
   * **ids** — `cellars.id`: the viewer's own (created or co-owned) first, then
   * everyone else's, each by most recent activity (decision D13). Hydrated
   * through `CellarActor.get`. `section` narrows to one of
   * {@link COLLECTION_SECTIONS} (D2); omitted or null is the whole set.
   */
  list(
    ctx: Ctx,
    page: PageArgs,
    section?: CollectionSection | null,
  ): Promise<Page<string>>;
  /**
   * The `/search` landing line ("N bottles across M cellars"), UI parity G36.
   *
   * **Not** `list`'s set. `list` is every cellar the viewer may *see*, which
   * includes strangers' PUBLIC cellars and friends' FRIENDS ones; summing it
   * told a user they owned other people's bottles. The old page
   * (`82450ad1:src/components/search/fragments.ts`) counted cellars the viewer
   * created or co-owns — so that is whose cellars this counts. Per type it
   * counts **bottles still in the cellar** (decision D13), as every cellar
   * card does; the old page's distinct items, finished ones included, were
   * the drift D13 removed.
   */
  stats(ctx: Ctx): Promise<CollectionStatsDto>;
  /**
   * UI parity G9 — the item page's "Located in": for each ref, the ids of the
   * cellars holding a **non-empty** bottle of it that the viewer may see
   * (`canSeeCellar`, the same clause as `list`), by cellar name. Aligned to
   * `refs`; one statement for the whole batch, so a page of cards is one call.
   * Ids, hydrated through `CellarActor.get`, which re-checks visibility.
   */
  containing(
    ctx: Ctx,
    refs: readonly ItemRef[],
  ): Promise<readonly CappedList<string>[]>;
  /**
   * **projection** — Home's Continue shelf (X10): open bottles (`open_at` set,
   * `empty_at` not) in cellars the viewer created or co-owns — `stats`'s
   * set, never a friend's or a stranger's — most recently opened first. A
   * `cellar_items` row has no entity actor of its own (it belongs to
   * `CellarActor(cellar)`), so the rows come back whole.
   */
  openBottles(ctx: Ctx, page: PageArgs): Promise<Page<CellarItemDto>>;
  /**
   * X09 — where "Your bottles" are: for each ref, the ids of the cellars the
   * viewer **created or co-owns** (privacy plays no part, as in `stats`)
   * holding a bottle of it — a finished one too when `includeFinished` — by
   * cellar name. Aligned to `refs`; one statement for the batch. Never anyone
   * else's cellar, however visible: these are the bottles you can pour.
   */
  ownContaining(
    ctx: Ctx,
    refs: readonly ItemRef[],
    includeFinished?: boolean | null,
  ): Promise<readonly CappedList<string>[]>;
  /**
   * X12 — universal search's "Your bottles": open bottles in cellars the
   * viewer **created or co-owns** (`stats`' set, not `list`'s — a friend's
   * bottle is not yours) whose item name matches the term, one hit per item
   * per cellar. Matched by name only — substring, or pg_trgm word
   * similarity for a typo — so it answers the same with or without an AI
   * provider.
   */
  findBottles(ctx: Ctx, input: BottleSearchInput): Promise<BottleSearchDto>;
  /** qa2 PR 2: "All bottles" — every drink in `stats`' cellars, by cellar. */
  itemGroups(
    ctx: Ctx,
    args: ViewerItemGroupsArgs,
  ): Promise<ViewerItemGroupPage>;
  /** qa2 PR 2 — see `drink-tonight.ts`. */
  drinkTonight(ctx: Ctx, args: DrinkTonightArgs): Promise<DrinkTonightDto>;
};

/** {@link CellarsCollectionActorInterface.findBottles}. */
export type BottleSearchInput = {
  readonly term: string;
  /** 1 to {@link BOTTLE_SEARCH_RESULT_CAP}; defaults to it. */
  readonly limit?: number | null;
};

/** How many hits `findBottles` returns at most. */
export const BOTTLE_SEARCH_RESULT_CAP = 100;

export type BottleSearchHit = {
  /** The oldest open bottle of the item in that cellar: where a tap goes. */
  readonly cellarItemId: string;
  readonly cellarId: string;
  readonly cellarName: string;
  readonly item: ItemRef;
  readonly itemName: string;
  /** Open bottles of the item in that cellar, at least 1. */
  readonly bottleCount: number;
};

export type BottleSearchDto = {
  readonly hits: readonly BottleSearchHit[];
  /** Every matching (item, cellar) pair, not only the ones returned. */
  readonly totalCount: number;
};

/** {@link CellarsCollectionActorInterface.stats}. */
export type CollectionStatsDto = {
  /** Cellars the viewer created or co-owns. */
  readonly cellarCount: number;
  /**
   * Bottles still in those cellars (`empty_at is null`), per type — decision
   * D13: the same count every cellar card shows. Two bottles of one wine are
   * 2; a finished bottle is 0.
   */
  readonly itemCounts: ItemTypeCountsDto;
  /** qa2 PR 2: those of them that are open, by type. */
  readonly openCounts: ItemTypeCountsDto;
};

export const CellarsCollectionActorDescriptor: ActorDescriptor<CellarsCollectionActorInterface> =
  {
    actorType: "CellarsCollectionActor",
    category: "collection",
    methods: {
      list: {},
      stats: {},
      containing: {},
      ownContaining: {},
      findBottles: {},
      openBottles: {},
      // Only with `search`, which embeds it (`MODEL_BACKED_FIELDS`).
      itemGroups: { modelBacked: true },
      drinkTonight: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* CheckInsCollectionActor(viewerId) — item detail                             */
/* -------------------------------------------------------------------------- */

/**
 * The item page's check-in list is `ItemCheckInDto` (`./check-ins.ts`, X02):
 * one log entry, with the cellar it came from deliberately **absent**.
 *
 * §1.6's settled reading of this surface is that it *"names the drinker rather
 * than where the bottle sat"*. `CellarActor.checkIns` carries `cellarItemId`
 * because you reached it by naming that cellar; here you reached it by naming
 * an item, and echoing the cellar item id back would hand a friend-of-a-drinker
 * a row id inside a cellar they may not be able to see — the oracle B1 refused,
 * one field smaller.
 */
/**
 * Whose entries an item's check-in list holds. `ALL` is the C3 surface (yours,
 * your companions', your friends', and any from a cellar you can see); `MINE`
 * is the item page's "Your log" (D8) — entries about the viewer only;
 * `FRIENDS` (H5-155) is the entries the viewer's friends logged, still under
 * `canSeeCheckIn`, so it narrows `ALL` and never widens it.
 */
export const ITEM_CHECK_IN_SCOPES = ["ALL", "MINE", "FRIENDS"] as const;
export type ItemCheckInScope = (typeof ITEM_CHECK_IN_SCOPES)[number];

/**
 * `CheckInsCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * §2.2: *"item detail check-in history: mine + friends' for an item"*.
 *
 * **`list` returns a projection, not ids, and §2.2 is not implementable as
 * written.** A `check_ins` row has no entity actor of its own: §3 makes
 * `CellarActor` its writer, and `CellarActor` is keyed by **cellar** id, so
 * there is nothing a check-in id could be dataloaded through. Returning ids
 * would force `services/api` to invent a second lookup that does not exist. The row
 * is also four small fields — an id round trip would cost more than the row.
 *
 * ## Visibility: `canSeeCheckIn`, unchanged (§1.6, settled by B1)
 *
 * Author **or** friend-of-author, exactly as A4 wrote it. The looser rule is
 * right *here* and wrong on `CellarActor.checkIns` because the two surfaces
 * have different entry points; §1.6 spells out the full argument and C3
 * deliberately changes neither the policy function nor the cellar-scoped
 * caller. `canSeeCheckIn` also passes anything inside a cellar the viewer can
 * see, which keeps a co-owner's own history visible to them here too.
 */
export type CheckInsCollectionActorInterface = {
  /**
   * **projection** — check-ins on `item`, newest first, filtered by
   * `canSeeCheckIn`. See the type doc: a check-in has no entity actor to load.
   */
  list(
    ctx: Ctx,
    item: ItemRef,
    page: PageArgs,
    scope?: ItemCheckInScope | null,
  ): Promise<Page<ItemCheckInDto>>;
};

export const CheckInsCollectionActorDescriptor: ActorDescriptor<CheckInsCollectionActorInterface> =
  {
    actorType: "CheckInsCollectionActor",
    category: "collection",
    methods: {
      list: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* TierListsCollectionActor(viewerId) — /tier-lists                            */
/* -------------------------------------------------------------------------- */

/**
 * `TierListsCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * §2.2: *"`/tier-lists` — ids"*.
 *
 * **`list` returns ids.** `TierListActor.get` is a cached-aggregate read that
 * also supplies `itemCount`, and the `/tier-lists` card wants the header. Same
 * shape as `CellarsCollectionActor`, hydrated through the `TierList`
 * DataLoader.
 *
 * Visibility is `canSeeTierList` — the same four branches C1 already applies to
 * a tier-list *filter* (`lib/tier-list-visibility.ts`) and B7 applies to a
 * single tier list. This list is one of the surfaces that must not disagree
 * with those, which is why it calls the same policy function rather than
 * re-deriving the rule in SQL.
 */
export type TierListsCollectionActorInterface = {
  /**
   * **ids** — `tier_lists.id`, most recently changed first. `section`
   * narrows to one of {@link COLLECTION_SECTIONS} (D2); omitted or null is
   * every list the viewer may see.
   */
  list(
    ctx: Ctx,
    page: PageArgs,
    section?: CollectionSection | null,
  ): Promise<Page<string>>;
  /**
   * **ids** — one other person's lists, for a viewer who is not their friend
   * (PEOPLE-25): what `list`'s `DISCOVER` section holds of theirs, so PUBLIC
   * lists only, most recently changed first. `totalCount` counts those and
   * nothing else. Empty for a friend (`profileTierLists` is theirs), for the
   * viewer themself, for nobody and for a malformed id alike.
   */
  publicOf(ctx: Ctx, userId: string, page: PageArgs): Promise<Page<string>>;
  /**
   * UI parity G8 — "On lists": for each entry (an item or a place), the
   * `tier_list_items` rows ranking it on a list the viewer may see
   * (`canSeeTierList`, the same clause as `list`), most recently changed list
   * first. Aligned to `refs`, one statement per batch.
   *
   * The old `ItemTierLists` query had no such filter and leaked the **names**
   * of other people's private lists (`e4-decisions.md`); a row on a list the
   * viewer cannot see is never returned, so neither is its list id.
   */
  entriesOf(
    ctx: Ctx,
    refs: readonly TierListEntryRef[],
  ): Promise<readonly CappedList<TierListItemDto>[]>;
  /**
   * X16's templates: for each of the seven entry types, in
   * `TIER_LIST_ENTRY_TYPES` order, how many you have rated — distinct items
   * you reviewed, places you rated (and may still see). What a list
   * `createTierList(startFrom: RATINGS)` would hold, before the
   * `MAX_BATCH_ADD` cap.
   */
  templates(ctx: Ctx): Promise<readonly TierListTemplateDto[]>;
};

export const TierListsCollectionActorDescriptor: ActorDescriptor<TierListsCollectionActorInterface> =
  {
    actorType: "TierListsCollectionActor",
    category: "collection",
    methods: {
      list: {},
      publicOf: {},
      entriesOf: {},
      templates: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* FavoritesCollectionActor(viewerId) — /favorites                             */
/* -------------------------------------------------------------------------- */

/**
 * `FavoritesCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * §2.2: *"`/favorites` — ids (typed `Item` refs)"*. Moved here from `items.ts`,
 * where A7 declared it early so `me.favorites` could be written before C3
 * existed; the descriptor and the method signature are unchanged, so nothing
 * that imports it from `@cellar-assistant/contracts` notices.
 *
 * **`list` returns ids.** This is the worked example §1.5 is written around and
 * `schema.test.ts` already pins: one collection call returns typed refs across
 * up to six item tables, and `plugin-dataloader` turns them into one batch of
 * parallel `ItemActor.get` invocations. An `item_favorites` row carries nothing
 * else worth returning — its only other column is `created_at`.
 */
export type FavoritesCollectionActorInterface = {
  /**
   * **ids** — typed `Item` refs, newest favourite first. `types` (UI parity
   * G25, the old page's `item_favorites(where: {type: {_in}})`) filters before
   * paging, so `totalCount` follows it; omitted, `null` or empty means all six.
   */
  list(
    ctx: Ctx,
    page: PageArgs,
    types?: readonly ItemType[] | null,
  ): Promise<Page<ItemRef>>;
};

export const FavoritesCollectionActorDescriptor: ActorDescriptor<FavoritesCollectionActorInterface> =
  {
    actorType: "FavoritesCollectionActor",
    category: "collection",
    methods: {
      list: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* FriendsCollectionActor(viewerId) — /friends                                 */
/* -------------------------------------------------------------------------- */

/** One `friends` row, as an id plus the one column the row itself carries. */
export type FriendEdgeDto = {
  /** The *other* user. Hydrated through `UserActor.getProfile`. */
  readonly userId: string;
  /** ISO-8601 `friends.created_at`. */
  readonly since: string;
};

/**
 * A `friend_requests` row, relative to the viewer.
 *
 * `friend_requests.user_id` is always the requester, so one row is `OUTGOING`
 * for them and `INCOMING` for the recipient — the direction is computed here
 * rather than stored, exactly as `FriendRequestDto` does.
 */
export type FriendRequestRowDto = {
  readonly id: string;
  readonly requesterId: string;
  readonly recipientId: string;
  readonly status: FriendRequestStatus;
  readonly direction: "INCOMING" | "OUTGOING";
  /** The user on the other end. Hydrated through `UserActor.getProfile`. */
  readonly otherUserId: string;
};

/** `friend_requests` rows to return. `ALL` is both, newest first. */
export const FRIEND_REQUEST_FILTERS = ["INCOMING", "OUTGOING", "ALL"] as const;
export type FriendRequestFilter = (typeof FRIEND_REQUEST_FILTERS)[number];

export const isFriendRequestFilter = (
  value: string,
): value is FriendRequestFilter =>
  (FRIEND_REQUEST_FILTERS as readonly string[]).includes(value);

/* -------------------------------------------------------------------------- */
/* Recent activity — /search's discovery feed (UI parity G31)                  */
/* -------------------------------------------------------------------------- */

/**
 * The three kinds the old `/search` feed merged
 * (`82450ad1:src/components/search/RecentActivity.tsx`): a bottle added to a
 * cellar, an item review, an entry added to a tier list.
 */
export const ACTIVITY_KINDS = [
  "ADDED",
  "REVIEWED",
  "TIER_LISTED",
  // X02: a drink logged — by the viewer, a friend, or a table the viewer sat at.
  "CHECKED_IN",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const isActivityKind = (value: string): value is ActivityKind =>
  (ACTIVITY_KINDS as readonly string[]).includes(value);

/** The old feed's `limit: 6` per query — and the default here. */
export const ACTIVITY_DEFAULT_LIMIT = 6;
/** Rows held per kind, at most. Over it is a `VALIDATION` error. */
export const ACTIVITY_MAX_LIMIT = 20;

/**
 * Which kinds, and how many of each. `kinds` empty means all three — the old
 * `?activity=` with nothing selected.
 */
export type ActivityFilter = {
  readonly kinds: readonly ActivityKind[];
  readonly limit: number;
};

/* -------------------------------------------------------------------------- */
/* Friends feed — Home's "Friends" section (X10)                               */
/* -------------------------------------------------------------------------- */

/**
 * Where a page of the friends feed ended: the last entry's instant (to the
 * millisecond, as `occurredAt` carries it), kind and source row id. The
 * feed's order is `occurredAt` newest first, then kind A→Z, then id Z→A —
 * `recentActivity`'s order — and a cursor names one point in it exactly, so
 * the next page starts strictly after it whichever kind it was.
 */
export type ActivityFeedCursor = {
  readonly at: string;
  readonly kind: ActivityKind;
  readonly id: string;
};

/**
 * Whose rows `friendsFeed` reads (MC-feed, L28): `FRIENDS` the viewer's
 * friends (the default, and the feed's first behaviour), `VIEWER` the
 * viewer's own, `ALL` both merged into one keyset page.
 */
export const FEED_AUTHORS = ["ALL", "VIEWER", "FRIENDS"] as const;
export type FeedAuthors = (typeof FEED_AUTHORS)[number];

export const isFeedAuthors = (value: unknown): value is FeedAuthors =>
  typeof value === "string" &&
  (FEED_AUTHORS as readonly string[]).includes(value);

/**
 * What `friendsFeed` reads: the kinds (empty = all four) and whose rows
 * (absent = `FRIENDS`). `authorId` narrows `authors` to one person in it
 * (H5-29's day view): an id outside `authors` reads nothing, so it never
 * widens what the viewer may see. `during` keeps the rows whose
 * `occurredAt` lies in `[from, until)` — the viewer's local day, which only
 * the browser knows, sent as two ISO instants.
 */
export type FriendsFeedFilter = {
  readonly kinds: readonly ActivityKind[];
  readonly authors?: FeedAuthors;
  readonly authorId?: string;
  readonly during?: { readonly from: string; readonly until: string };
};

/** The longest `during` the feed takes: a local day, DST's 25 h included. */
export const FEED_DURING_MAX_MS = 25 * 60 * 60 * 1000;

const FEED_CURSOR_PREFIX = "feed:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** `feed:<iso>|<kind>|<uuid>` — opaque to clients, readable in a log. */
export const activityFeedCursor = (entry: {
  readonly occurredAt: string;
  readonly kind: ActivityKind;
  readonly id: string;
}): string =>
  `${FEED_CURSOR_PREFIX}${new Date(entry.occurredAt).toISOString()}|${entry.kind}|${entry.id}`;

/**
 * Reads a cursor back. Refuses anything the server did not mint — a cursor
 * from another list, or a hand-edited one — rather than starting the page
 * somewhere it was not asked to.
 */
export const parseActivityFeedCursor = (cursor: string): ActivityFeedCursor => {
  const refuse = (): never => {
    throw new ValidationError(`not a feed cursor: ${cursor}`);
  };
  if (!cursor.startsWith(FEED_CURSOR_PREFIX)) refuse();
  const [at, kind, id, ...rest] = cursor
    .slice(FEED_CURSOR_PREFIX.length)
    .split("|");
  if (
    rest.length > 0 ||
    at === undefined ||
    kind === undefined ||
    id === undefined ||
    !ISO_MS.test(at) ||
    Number.isNaN(Date.parse(at)) ||
    !isActivityKind(kind) ||
    !UUID.test(id)
  ) {
    return refuse();
  }
  return { at, kind, id };
};

/**
 * Whether `entry` comes after `cursor` in the feed's order — the rule each
 * kind's SQL applies, stated once in plain code for the tests to hold it to.
 */
export const isAfterFeedCursor = (
  entry: {
    readonly occurredAt: string;
    readonly kind: ActivityKind;
    readonly id: string;
  },
  cursor: ActivityFeedCursor,
): boolean => {
  const at = new Date(entry.occurredAt).toISOString();
  if (at !== cursor.at) return at < cursor.at;
  if (entry.kind !== cursor.kind) return entry.kind > cursor.kind;
  return entry.id < cursor.id;
};

/** The feed's order: newest first, then kind A→Z, then id Z→A. */
export const compareFeedEntries = (
  a: {
    readonly occurredAt: string;
    readonly kind: ActivityKind;
    readonly id: string;
  },
  b: {
    readonly occurredAt: string;
    readonly kind: ActivityKind;
    readonly id: string;
  },
): number => {
  const atA = new Date(a.occurredAt).toISOString();
  const atB = new Date(b.occurredAt).toISOString();
  if (atA !== atB) return atA < atB ? 1 : -1;
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
};

/**
 * One feed row — **projection**: none of the three source rows has an entity
 * actor addressable by its own id (`item_reviews` belongs to `ItemActor(item)`,
 * `tier_list_items` to `TierListActor(list)`, `cellar_items` to
 * `CellarActor(cellar)`). Everything an id *can* hydrate is an id: the author
 * (`UserActor.getProfile`), the item (`ItemActor.get`), the list
 * (`TierListActor.get`, which applies `canSeeTierList` again) and the cellar
 * (`CellarActor.get`, `canSeeCellar` again).
 *
 * Exactly one of `review` / `tierListItem` / `cellarItemId` / `checkIn` is
 * set, by `kind` (`cellarItemId` for ADDED).
 */
export type ActivityEntryDto = {
  readonly kind: ActivityKind;
  /** The source row's id — unique within a kind, not across kinds. */
  readonly id: string;
  /** ISO-8601 `created_at` of the source row; the feed's order. */
  readonly occurredAt: string;
  /** Who did it: the reviewer, the list's creator, the bottle's adder. */
  readonly userId: string;
  /** The item, or `null` for a tier-listed place. */
  readonly item: ItemRef | null;
  /** The tier-listed place, or `null`. */
  readonly placeId: string | null;
  readonly review: ItemReviewDto | null;
  readonly tierListItem: TierListItemDto | null;
  /** 1-based position in the list (band desc, position asc), TIER_LISTED only. */
  readonly rank: number | null;
  readonly cellarId: string | null;
  readonly cellarItemId: string | null;
  /** The log entry, CHECKED_IN only — `canSeeCheckIn` decided it is shown. */
  readonly checkIn: ItemCheckInDto | null;
};

/* -------------------------------------------------------------------------- */
/* A friend's profile — X18                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Whose profile a `profile*` read is about. An object rather than a bare id so
 * `FriendsCollectionActor`'s one `authorize` can tell it from a
 * `FriendRequestFilter` (a string) and an `ActivityFilter`.
 */
export type ProfileFilter = { readonly profileOf: string };

export const isProfileFilter = (value: unknown): value is ProfileFilter =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { profileOf?: unknown }).profileOf === "string" &&
  Object.keys(value).length === 1;

/**
 * F-51: whose latest activity to read — a page of the viewer's friends, by
 * user id. At most {@link LATEST_ACTIVITY_MAX_IDS}; an id that is not one of
 * the viewer's friends answers `null`, like a friend with nothing visible.
 */
export type LatestActivityFilter = { readonly latestOf: readonly string[] };

/** The most ids one {@link LatestActivityFilter} may carry (a friends page). */
export const LATEST_ACTIVITY_MAX_IDS = 100;

export const isLatestActivityFilter = (
  value: unknown,
): value is LatestActivityFilter =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray((value as { latestOf?: unknown }).latestOf) &&
  Object.keys(value).length === 1;

/**
 * F-94: the person whose mutual friends with the viewer to count — any
 * profile the viewer may see (`canSeeProfile`), friend or not.
 */
export type MutualFriendsFilter = { readonly mutualWith: string };

export const isMutualFriendsFilter = (
  value: unknown,
): value is MutualFriendsFilter =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { mutualWith?: unknown }).mutualWith === "string" &&
  Object.keys(value).length === 1;

/**
 * F-94: the viewer's own friends who are also friends of someone — how many,
 * and the first by name (the locked profile's "Friend of …"). Only ever the
 * viewer's own friends, so it names nobody the viewer does not already know.
 */
export type MutualFriendsDto = {
  readonly count: number;
  /** The first mutual friend by display name, or `null` with none. */
  readonly firstUserId: string | null;
};

/**
 * The one answer every refused profile gets — not a friend, no such user,
 * yourself, or not a user id at all. One message for all of them, so the
 * answer is never an oracle for whether an account exists (D24).
 */
export const PROFILE_NOT_SHARED =
  "This profile doesn't exist or isn't shared with you.";

/**
 * A friend, as their profile page opens (X18): who, and since when. The
 * profile itself is `UserActor.getProfile`, hydrated by the API's loader.
 */
export type FriendProfileDto = {
  readonly userId: string;
  /** ISO-8601: when the friendship began (the newer of its two rows). */
  readonly since: string;
};

/**
 * `FriendsCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * §2.2: *"`/friends`: friends, incoming/outgoing requests — ids + request
 * rows"*. Both halves of that phrase are methods here, and they take opposite
 * answers to §1.5's question:
 *
 * - **`friends` returns ids** (plus `since`, which is the only column a
 *   `friends` row has beyond the two user ids). A user profile is an entity
 *   actor read — `UserActor.getProfile` — so the page is ids and the
 *   `UserProfile` DataLoader fans them out in one batch. B4's
 *   `UserActor.friends` returns `FriendDto` with the profile already inlined,
 *   which is an N+1 *inside* the actor turn; this is the same list without it.
 * - **`requests` returns a projection**, because a `friend_requests` row has no
 *   entity actor: §3 makes `UserActor` its writer and only the *requester's*
 *   actor may write it, so there is no per-request actor to address. The row's
 *   own four fields come back whole and only `otherUserId` is dataloaded.
 *
 * Both are the viewer's own rows and nobody else's; the viewer-key check is the
 * whole of the authorization, because `friends` and `friend_requests` are
 * visible only to the two people named in them (B4's rule).
 */
export type FriendsCollectionActorInterface = {
  /** **ids** — the other user in each `friends` row, newest friendship first. */
  friends(ctx: Ctx, page: PageArgs): Promise<Page<FriendEdgeDto>>;
  /** **projection** — `friend_requests` rows; `otherUserId` is the only id. */
  requests(
    ctx: Ctx,
    filter: FriendRequestFilter,
    page: PageArgs,
  ): Promise<Page<FriendRequestRowDto>>;
  /**
   * **projection** (see `ActivityEntryDto`) — UI parity G31. The newest
   * `filter.limit` rows of each requested kind written by the viewer or one of
   * their friends, merged newest first. Whose activity is decided here, from
   * the viewer's own `friends` rows — no user id crosses the API — and each
   * kind keeps its source's rule: a tier-list entry only from a list
   * `canSeeTierList` admits, a bottle only from a cellar `canSeeCellar`
   * admits. Reviews are world-readable to a signed-in viewer (`ItemActor`).
   */
  recentActivity(
    ctx: Ctx,
    filter: ActivityFilter,
  ): Promise<readonly ActivityEntryDto[]>;
  /**
   * **projection** — Home's Friends section (X10): what the viewer's
   * **friends** did (never the viewer's own rows), every kind keeping
   * `recentActivity`'s rule, newest first and paged for real. The cursor is
   * an {@link ActivityFeedCursor}: each kind reads `first + 1` rows strictly
   * after it, the merge keeps `first`, so a page never skips or repeats a row
   * however the kinds interleave.
   */
  friendsFeed(
    ctx: Ctx,
    filter: FriendsFeedFilter,
    page: PageArgs,
  ): Promise<Page<ActivityEntryDto>>;
  /**
   * X18: a friend's profile — `NotFound` ({@link PROFILE_NOT_SHARED}) for
   * anyone who is not the viewer's friend, the viewer included, and for an
   * id that names nobody, with the same message.
   */
  profile(ctx: Ctx, userId: string): Promise<FriendProfileDto>;
  /**
   * **ids** — the friend's own tier lists that `canSeeTierList` admits
   * (PUBLIC or FRIENDS; never their PRIVATE ones), most recently changed
   * first. Empty for anyone who is not a friend.
   */
  profileTierLists(
    ctx: Ctx,
    filter: ProfileFilter,
    page: PageArgs,
  ): Promise<Page<string>>;
  /**
   * **ids** — cellars the friend created or co-owns that `canSeeCellar`
   * admits, newest first. Empty for anyone who is not a friend.
   */
  profileCellars(
    ctx: Ctx,
    filter: ProfileFilter,
    page: PageArgs,
  ): Promise<Page<string>>;
  /**
   * **projection** — the friend's drink log (entries about them), newest
   * first, filtered by `canSeeCheckIn`. Empty for anyone who is not a friend.
   */
  profileLogs(
    ctx: Ctx,
    filter: ProfileFilter,
    page: PageArgs,
  ): Promise<Page<ItemCheckInDto>>;
  /**
   * F-51 — **projection**: each friend's newest activity entry, aligned to
   * `filter.latestOf`, by `recentActivity`'s rules for every kind (a PRIVATE
   * list's entry, a hidden cellar's bottle or a log `canSeeCheckIn` refuses
   * never counts). `null` for a friend with nothing visible and for an id that
   * is not a friend. One statement per kind for the whole page.
   */
  latestActivity(
    ctx: Ctx,
    filter: LatestActivityFilter,
  ): Promise<readonly (ActivityEntryDto | null)[]>;
  /**
   * F-94: the viewer's friends who are also `filter.mutualWith`'s friends.
   * Answered for anyone `canSeeProfile` admits, friend or not; the viewer
   * themself, an id that names nobody and a malformed id all answer
   * `{ count: 0, firstUserId: null }`, so it is no oracle for an account.
   */
  mutualFriends(
    ctx: Ctx,
    filter: MutualFriendsFilter,
  ): Promise<MutualFriendsDto>;
};

export const FriendsCollectionActorDescriptor: ActorDescriptor<FriendsCollectionActorInterface> =
  {
    actorType: "FriendsCollectionActor",
    category: "collection",
    methods: {
      friends: {},
      requests: {},
      recentActivity: {},
      friendsFeed: {},
      profile: {},
      profileTierLists: {},
      profileCellars: {},
      profileLogs: {},
      latestActivity: {},
      mutualFriends: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* MenuScansCollectionActor(viewerId) — /map/scans                             */
/* -------------------------------------------------------------------------- */

/**
 * `MenuScansCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * §2.2: *"`/map/scans` — ids"*.
 *
 * **`list` returns ids.** `MenuScanActor.get` is a cached-aggregate read and
 * `MenuScanDto` is twenty fields wide — status, counts, timings, three place
 * columns — so the list returns uuids and the `MenuScan` DataLoader fans them
 * out. It is also the one place where ids buy a *safety* property: every id in
 * the page belongs to the viewer, and `MenuScanActor.get` re-checks that
 * independently (§2.1, "scan owner only"), so the fan-out cannot widen what the
 * list decided.
 *
 * Scans are **owner-only** (§2.1, enforced by B8): this list is the viewer's
 * own scans and no one else's, ever.
 */
export type MenuScansCollectionActorInterface = {
  /** **ids** — `menu_scans.id` for the viewer, most recently scanned first. */
  list(ctx: Ctx, page: PageArgs): Promise<Page<string>>;
  /**
   * X07 — what each of a page of menu lines means to the viewer: whether they
   * scanned it (and so may correct its match), and the grounded reasons a
   * matched line might matter to them (`MenuLineForYouDto`). Aligned to
   * `lineIds`; an id that names no line answers `canCorrectMatch: false` and
   * no reasons. Reads only the viewer's own rows and their friends' ratings,
   * so it says nothing about a line the viewer could not already see. At most
   * `REVERSE_EDGE_MAX_PARENTS` ids per call.
   */
  lineContext(
    ctx: Ctx,
    lineIds: readonly string[],
  ): Promise<readonly MenuLineContextDto[]>;
};

export const MenuScansCollectionActorDescriptor: ActorDescriptor<MenuScansCollectionActorInterface> =
  {
    actorType: "MenuScansCollectionActor",
    category: "collection",
    methods: {
      list: {},
      lineContext: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* MatchSuggestionsCollectionActor(viewerId) — /discoveries                    */
/* -------------------------------------------------------------------------- */

/**
 * `MatchSuggestionsCollectionActor(viewerId)` — collection actor, **C3**.
 *
 * ## §2.2's scope for this actor is withdrawn, and this is the replacement
 *
 * §2.2 describes `/discoveries` as *"pending `item_match_suggestions` for
 * **places the viewer has interacted with**"* — that is, other people's scans,
 * reached through a `user_place_interactions` join. **That is wrong and is not
 * implemented.** Menu scans are owner-only (§2.1, enforced by B8's
 * `MenuScanActor.#requireOwner`), and every `item_match_suggestion` hangs off a
 * `place_menu_items` row that carries the `menu_scan_id` it came from. Serving
 * a suggestion derived from somebody else's scan would leak, per suggestion,
 * that a particular person scanned a particular menu at a particular place —
 * the same class of leak as the cellar oracle B1 refused and the tier-list
 * filter C1 closed. A visit-interaction join does not make it safe: it only
 * changes *which* stranger's scan you get.
 *
 * **`/discoveries` is the viewer's own pending suggestions from the viewer's
 * own scans**, ordered by confidence. The `menu_scans.user_id = viewer` join is
 * the authorization, and it is in the `where` clause rather than in a filter
 * applied afterwards, so there is no ordering in which it can be skipped.
 *
 * ## `list` returns a projection
 *
 * §2.2 already says so ("**projection** (includes `scanId`)") and the reason is
 * the same as `CheckInsCollectionActor`'s: an `item_match_suggestion` has no
 * entity actor. §3 makes `MenuScanActor` its writer and that actor is keyed by
 * **scan**, so a suggestion id addresses nothing. The row also *is* the screen
 * — name, confidence, reasoning, and the suggested target — with the single
 * exception of the target itself, which is a typed `ItemRef` or a recipe id and
 * is dataloaded through `ItemActor` / `RecipeActor` like any other id.
 */
export type MatchSuggestionsCollectionActorInterface = {
  /**
   * **projection** — pending suggestions from the viewer's own scans, most
   * confident first. `MatchSuggestionDto.menuScanId` is §2.2's `scanId`.
   */
  list(ctx: Ctx, page: PageArgs): Promise<Page<MatchSuggestionDto>>;
  /**
   * UI parity G20 — the menu line behind each suggestion (`placeMenuItemId`),
   * for a page of suggestions in one statement. Aligned to `menuItemIds`;
   * `null` for a line that is not on one of the **viewer's own** scans — the
   * same `menu_scans.user_id = viewer` join `list` is authorized by, so this
   * reaches no line a suggestion the viewer may see could not already name.
   * At most `REVERSE_EDGE_MAX_PARENTS` ids per call.
   */
  menuItemsOf(
    ctx: Ctx,
    menuItemIds: readonly string[],
  ): Promise<readonly (PlaceMenuItemDto | null)[]>;
};

export const MatchSuggestionsCollectionActorDescriptor: ActorDescriptor<MatchSuggestionsCollectionActorInterface> =
  {
    actorType: "MatchSuggestionsCollectionActor",
    category: "collection",
    methods: {
      list: {},
      menuItemsOf: {},
    },
  };

/* -------------------------------------------------------------------------- */
/* RecipeGroupsCollectionActor(hash) — /recipes                                */
/* -------------------------------------------------------------------------- */

/**
 * The `/recipes` index filter.
 *
 * `term` is UI parity G26: the old `/recipes` page had one search box, an
 * `_ilike` over a group's name, its description and its versions' names, and
 * it narrowed **this** list — same alphabetical order, same paging, same
 * totals. `RecipeSearchActor` (§2.3) still owns ranked free text over recipes;
 * this is a filter on the index, not a second ranking, so the two cannot
 * disagree about order.
 */
/**
 * How `/recipes` is ordered (UI parity #15). `NEWEST` — `created_at` desc,
 * ties by id — is the default because it is what the old page did
 * (`82450ad1:src/hooks/useOptimizedRecipeGroupSearch.ts`, `order_by:
 * { created_at: desc }`); `NAME` is alphabetical, ties by id, which is the
 * order this list had before the parity fix. A group with no `created_at`
 * sorts as the oldest.
 */
export const RECIPE_GROUP_ORDERS = ["NEWEST", "NAME"] as const;
export type RecipeGroupOrder = (typeof RECIPE_GROUP_ORDERS)[number];
export const DEFAULT_RECIPE_GROUP_ORDER: RecipeGroupOrder = "NEWEST";

/** `orderBy` as the actor applies it and as the actor id hashes it. */
export const normalizeRecipeGroupOrder = (
  orderBy: RecipeGroupOrder | null | undefined,
): RecipeGroupOrder => orderBy ?? DEFAULT_RECIPE_GROUP_ORDER;

export type RecipeGroupsFilter = {
  readonly category?: RecipeCategory | null;
  /** `recipe_groups.base_spirit`, matched exactly. */
  readonly baseSpirit?: string | null;
  /**
   * Case-insensitive substring of the group's name or description, or of any
   * of its recipes' names. Trimmed; blank is no filter
   * ({@link normalizeRecipeGroupTerm}).
   */
  readonly term?: string | null;
  /**
   * The list's order; omitted is {@link DEFAULT_RECIPE_GROUP_ORDER}. Part of
   * the filter because a cursor is only meaningful under the order that
   * minted it — a page's `after` must come from a page of the same order.
   */
  readonly orderBy?: RecipeGroupOrder | null;
};

/** The most characters `RecipeGroupsFilter.term` may carry. */
export const RECIPE_GROUP_TERM_MAX_LENGTH = 200;

/**
 * `term` as the actor applies it and as the actor id hashes it: trimmed, and
 * `null` when blank, so `"  "` and an omitted term address one activation.
 */
export const normalizeRecipeGroupTerm = (
  term: string | null | undefined,
): string | null => {
  const trimmed = (term ?? "").trim();
  return trimmed === "" ? null : trimmed;
};

/**
 * `RecipeGroupsCollectionActor(hash(filter))` — collection actor, **C3**.
 *
 * §2.2: *"`/recipes` list, category filter, paged — **projection**"*.
 *
 * **`list` returns a projection** and §2.2 is right about why: this is the
 * high-cardinality catalog case. Every row on the index card — name,
 * description, category, base spirit, tags, image, recipe count — is a
 * `recipe_groups` column, so a page of ids would be N cold `RecipeGroupActor`
 * activations to re-read rows this query already has in hand.
 *
 * Catalog visibility (§1.6): any signed-in viewer. Recipe groups have no
 * privacy column.
 *
 * Keyed by `recipeGroupsCollectionActorId(filter)` rather than by nothing —
 * see the module doc on why §2.2's `()` would make `/recipes` a global
 * serialization point.
 */
export type RecipeGroupsCollectionActorInterface = {
  /**
   * **projection** — `RecipeGroupDto`, newest first unless `filter.orderBy`
   * says `NAME`.
   */
  list(
    ctx: Ctx,
    filter: RecipeGroupsFilter,
    page: PageArgs,
  ): Promise<Page<RecipeGroupDto>>;
  /**
   * UI parity G11 — an item page's "Used in Recipes": for each item, the
   * `recipe_ingredients` rows naming it, by recipe name. Aligned to
   * `filter.refs`, one statement per batch, addressed at
   * {@link recipeIngredientUsesActorId}. Recipes are catalog data (any
   * signed-in viewer, B6), so the rows need no further filter; the `Recipe`
   * behind each is hydrated through `RecipeActor.get`, which re-checks.
   */
  ingredientUses(
    ctx: Ctx,
    filter: RecipeIngredientUsesFilter,
  ): Promise<readonly CappedList<RecipeIngredientDto>[]>;
  /**
   * F-114 — `/recipes`' kind chips: for each base spirit the groups `list`
   * would return under `filter` carry, how many a chip of that value would
   * list (a bar kind counts its narrower kinds too, as `baseSpirit` filters
   * them). `filter.baseSpirit` is ignored by the count but still part of the
   * key, so call it with `baseSpirit: null`. Most groups first, then by name;
   * only kinds with at least one visible group.
   */
  baseSpiritCounts(
    ctx: Ctx,
    filter: RecipeGroupsFilter,
  ): Promise<readonly RecipeBaseSpiritCountDto[]>;
};

/** One kind chip's count ({@link RecipeGroupsCollectionActorInterface.baseSpiritCounts}). */
export type RecipeBaseSpiritCountDto = {
  readonly baseSpirit: string;
  readonly count: number;
};

/** The items one {@link RecipeGroupsCollectionActorInterface.ingredientUses} call reads. */
export type RecipeIngredientUsesFilter = {
  readonly refs: readonly ItemRef[];
};

/**
 * The actor id for one batch of ingredient uses — the ref set, sorted and
 * deduplicated, namespaced apart from {@link recipeGroupsCollectionActorId}.
 */
export const recipeIngredientUsesActorId = (
  filter: RecipeIngredientUsesFilter,
): string =>
  searchHash({
    kind: "recipe-ingredient-uses",
    // `Array.from`, not a spread: the client compiles contracts at a target
    // that cannot iterate a `Set`.
    refs: Array.from(
      new Set(filter.refs.map((ref) => `${ref.type}:${ref.id}`)),
    ).sort(),
  });

export const RecipeGroupsCollectionActorDescriptor: ActorDescriptor<RecipeGroupsCollectionActorInterface> =
  {
    actorType: "RecipeGroupsCollectionActor",
    category: "collection",
    methods: {
      list: {},
      ingredientUses: {},
      baseSpiritCounts: {},
    },
  };

/** The actor id for a `/recipes` filter. One activation per distinct filter. */
export const recipeGroupsCollectionActorId = (
  filter: RecipeGroupsFilter,
): string =>
  searchHash({
    kind: "recipe-groups",
    category: filter.category ?? null,
    baseSpirit: filter.baseSpirit ?? null,
    // Only when set, so every term-less filter keeps the id it always had.
    ...(normalizeRecipeGroupTerm(filter.term) === null
      ? {}
      : { term: normalizeRecipeGroupTerm(filter.term) }),
    // Likewise only when not the default, so the default order keeps it too.
    ...(normalizeRecipeGroupOrder(filter.orderBy) === DEFAULT_RECIPE_GROUP_ORDER
      ? {}
      : { orderBy: normalizeRecipeGroupOrder(filter.orderBy) }),
  });

/* -------------------------------------------------------------------------- */
/* BrandsCollectionActor(hash) — /brands                                       */
/* -------------------------------------------------------------------------- */

/**
 * The `/brands` index filter. Free text is `BrandSearchActor` (§2.3), for the
 * same reason `RecipeGroupsFilter` has none.
 */
export type BrandsFilter = {
  readonly brandType?: BrandType | null;
  /**
   * A7g: the brand whose **children** to list.
   *
   * D4 found `/brands/[id]` unable to reach a brand's children at all — the
   * page resolved its *parent* with a second `brand(id:)` call and had nothing
   * at all for the other direction, because it "needs `brands(parentBrandId:)`,
   * which does not exist". This is that.
   *
   * `null` and *absent* mean different things here, unlike `brandType`:
   * `undefined`/absent is "do not filter", while an explicit `null` would be
   * "brands with no parent" — a top-level-only index. Only the first is
   * exposed today, so the filter is read as absent-or-a-uuid and the key
   * builder normalises accordingly.
   */
  readonly parentBrandId?: string | null;
};

/**
 * `BrandsCollectionActor(hash(filter))` — collection actor, **C3**.
 *
 * §2.2: *"`/brands` index, paged — **projection**"*.
 *
 * **`list` returns a projection**, the other half of the catalog case §1.5
 * names outright ("projections for high-cardinality catalog lists (map, item
 * search, **brand index**)"). A `BrandDto` is the whole row and the index
 * renders all of it; hydrating a page of ids would be 20 cold `BrandActor`
 * activations per screen for data this query already returned.
 *
 * Catalog visibility (§1.6): any signed-in viewer. Brands have no privacy
 * column, and B3 already treats the brand catalog that way.
 */
export type BrandsCollectionActorInterface = {
  /** **projection** — `BrandDto`, alphabetical. */
  list(ctx: Ctx, filter: BrandsFilter, page: PageArgs): Promise<Page<BrandDto>>;
};

export const BrandsCollectionActorDescriptor: ActorDescriptor<BrandsCollectionActorInterface> =
  {
    actorType: "BrandsCollectionActor",
    category: "collection",
    methods: {
      list: {},
    },
  };

/** The actor id for a `/brands` filter. One activation per distinct filter. */
export const brandsCollectionActorId = (filter: BrandsFilter): string =>
  searchHash({
    kind: "brands",
    brandType: filter.brandType ?? null,
    parentBrandId: filter.parentBrandId ?? null,
  });

/* -------------------------------------------------------------------------- */
/* BrandLinksCollectionActor(hash) — Brand's reverse edges (A7g)               */
/* -------------------------------------------------------------------------- */

/**
 * Which brand's links to read. One field, but a named type rather than a bare
 * string, because `ScopedCollectionActorBase` re-derives the actor id from the
 * *input* on every turn and the two have to be one shape.
 */
export type BrandLinksFilter = {
  readonly brandId: string;
};

/**
 * `BrandLinksCollectionActor(hash(brandId))` — collection actor, **A7g**.
 *
 * ## Why a collection actor rather than fields on `BrandActor`
 *
 * D4 recorded that `Brand` has **no reverse edges at all** — no `items`, no
 * `places` — while the `/brands/[id]` page renders both. The tables
 * that answer them are not `BrandActor`'s: `TABLE_WRITERS` assigns
 * `item_brands` to `ItemActor` and `place_brands` to `PlaceActor`. So the
 * reverse edge cannot be a `BrandActor` method — §1.3 lets an entity actor
 * cache only what it writes, and `packages/db`'s single-writer test resolves
 * ownership from the file path.
 *
 * The three shapes that were available, and why this one:
 *
 *   1. **A method on `BrandActor`** — refused above.
 *   2. **`BrandActor` calling `ItemActor`/`PlaceActor`** — a *new synchronous
 *      entity→entity edge*, which §8.5 defines as a closed set. Adding one is
 *      a plan-level decision, and it would not even work: the fan-out is over
 *      an unknown number of items, which is the N+1 §1.5 exists to forbid.
 *   3. **A collection actor** — §1.1 grants the category exactly this: *"writes
 *      nothing | reads any table, directly via Drizzle"*, with no cache to go
 *      stale. Reading another actor's table is what the category is *for*, and
 *      it adds no edge to §8.5's set.
 *
 * ## Keyed by the brand, not a singleton
 *
 * §1.5 warns that a singleton read actor serializes every caller. The id is
 * `brandLinksCollectionActorId(filter)`, so `/brands/a` and `/brands/b` are
 * separate activations, and the base class refuses an activation addressed as
 * one brand and handed another.
 *
 * Catalog visibility (§1.6): any signed-in viewer, like the brand index and
 * B3's catalog rule. Neither `item_brands` nor `place_brands` has a privacy
 * column, and the items and places they name are catalog rows themselves.
 */
export type BrandLinksCollectionActorInterface = {
  /**
   * **ids** — `ItemRef`s for the items this brand made, hydrated by
   * `services/api`'s `Item` DataLoader (§1.5). Primary links first, then by
   * the link's age, so "the flagship first" is stable.
   */
  items(
    ctx: Ctx,
    filter: BrandLinksFilter,
    page: PageArgs,
  ): Promise<Page<ItemRef>>;

  /**
   * **projection** — the `place_brands` rows, carrying the relationship. The
   * `Place` behind each is resolved through `services/api`'s existing
   * place memo, so this returns links rather than places.
   */
  places(
    ctx: Ctx,
    filter: BrandLinksFilter,
    page: PageArgs,
  ): Promise<Page<PlaceBrandDto>>;

  /**
   * UI parity G24 — **projection**: the same `item_brands` rows and order as
   * `items`, carrying the link itself (`isPrimary`) for the brand page's
   * "Primary" chip.
   */
  itemLinks(
    ctx: Ctx,
    filter: BrandLinksFilter,
    page: PageArgs,
  ): Promise<Page<ItemBrandDto>>;

  /**
   * UI parity G23 — `item_brands` rows per brand, aligned to
   * `filter.brandIds`, in one statement. Addressed at
   * {@link brandItemCountsActorId}, not at one brand's id: a `/brands` page
   * asks for twenty counts at once.
   */
  itemCounts(
    ctx: Ctx,
    filter: BrandItemCountsFilter,
  ): Promise<readonly number[]>;

  /**
   * X23 — the type of each brand's **earliest-linked** item (`item_brands`
   * by `created_at`, then id), aligned to `filter.brandIds`; `null` for a
   * brand that carries no item. One statement for a page of brands,
   * addressed at {@link brandFirstItemTypesActorId}. The client infers a
   * brand's type from it when `brands.brand_type` says nothing (null or
   * `other`) — a fact read, not a write to the shared catalog.
   */
  firstItemTypes(
    ctx: Ctx,
    filter: BrandItemCountsFilter,
  ): Promise<readonly (ItemType | null)[]>;
};

/** The brands whose item counts one {@link BrandLinksCollectionActorInterface.itemCounts} call reads. */
export type BrandItemCountsFilter = {
  readonly brandIds: readonly string[];
};

export const BrandLinksCollectionActorDescriptor: ActorDescriptor<BrandLinksCollectionActorInterface> =
  {
    actorType: "BrandLinksCollectionActor",
    category: "collection",
    methods: {
      items: {},
      places: {},
      itemLinks: {},
      itemCounts: {},
      firstItemTypes: {},
    },
  };

/** One activation per brand. */
export const brandLinksCollectionActorId = (filter: BrandLinksFilter): string =>
  searchHash({ kind: "brand-links", brandId: filter.brandId });

/**
 * The actor id for one batch of brand item counts: the brand set, sorted and
 * deduplicated so the same page always lands on the same activation. Namespaced
 * apart from {@link brandLinksCollectionActorId}, so the two never collide.
 */
export const brandItemCountsActorId = (filter: BrandItemCountsFilter): string =>
  searchHash({
    kind: "brand-item-counts",
    brandIds: Array.from(new Set(filter.brandIds)).sort(),
  });

/**
 * The actor id for one batch of first-item types — {@link brandItemCountsActorId}'s
 * rule under its own namespace, so the two batches never share an activation.
 */
export const brandFirstItemTypesActorId = (
  filter: BrandItemCountsFilter,
): string =>
  searchHash({
    kind: "brand-first-item-types",
    brandIds: Array.from(new Set(filter.brandIds)).sort(),
  });
