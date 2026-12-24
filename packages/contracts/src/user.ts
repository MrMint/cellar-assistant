/**
 * The `User` aggregate as `services/api` sees it (migration plan §2.1 `UserActor`,
 * §1.7, B4).
 *
 * `UserActor(userId)` owns five tables — `friends` and `friend_requests` (rows
 * where `user_id` is *this* user), `item_favorites`, `user_place_interactions`
 * and `want_to_try` (X08). Profile fields are **not** among them: there is no
 * `public.users` table, and A6 moved identity to better-auth's `user` table
 * (`services/actors/src/auth/README.md`). `getProfile`/`updateProfile` therefore
 * proxy to better-auth rather than reading a table this actor owns.
 *
 * ## The two-sided friendship, in the type system
 *
 * `friends` is directed: one row per direction, and **no actor writes another
 * user's rows, even inside a transaction** (§1.2). So acceptance is two
 * idempotent calls (§1.7):
 *
 * 1. the recipient's `acceptFriendRequest` inserts *its own* `friends` row and,
 *    in the same transaction, an `outbox` row targeting
 *    `UserActor(requesterId).confirmFriendship`;
 * 2. the outbox delivers; the requester's actor inserts *its* row and closes
 *    the `friend_requests` row — which only it may write, because
 *    `friend_requests.user_id` is the requester.
 *
 * `rejectFriendRequest` / `withdrawFriendRequest` is the same shape. Every
 * `system` method below is reachable only from the outbox, and every one of
 * them is idempotent on a unique key, because delivery is at least once (§8.4).
 *
 * **`removeFriend` is deliberately not that shape (E2d).** It deletes both
 * `friends` rows in one transaction, so a caller's own next read sees the
 * removal, and `removeFriendOtherSide` degrades to reloading the other side's
 * activation. The reason is that `isFriend` matches either direction: a
 * half-delivered *acceptance* therefore reads as "friends", which is right,
 * while a half-delivered *removal* also reads as "friends", which is both
 * wrong and (target-stack's dead-letter note) fail-open. See
 * `services/actors/src/actors/user-actor.ts`.
 *
 * **These DTOs are the wire shape, not the row shape**: `timestamptz` crosses
 * the Dapr wire as an ISO-8601 string, because `services/api` has no Drizzle.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { AiCapabilities } from "./ai.ts";
import type { BarKind } from "./bar.ts";
import type { LastBatchArgs } from "./batches.ts";
import type { Ctx } from "./ctx.ts";
import type { SkipTonightInput } from "./drink-tonight.ts";
import type { FriendRequestStatus, PermissionType } from "./enums.ts";
import { type ItemRef, isItemType, itemActorId } from "./items.ts";
import type { Page, PageArgs } from "./page.ts";
import type {
  AcceptFriendInviteInput,
  AcceptFriendInviteResult,
  FriendInviteDto,
  FriendInvitePreviewDto,
} from "./share.ts";

/* -------------------------------------------------------------------------- */
/* Profile                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * What every surface that names a user shows: the friend list, a friend
 * request, user search.
 *
 * `email` is **viewer-dependent** — non-null for the owner and for an admin,
 * `null` for a friend and for a stranger. That is deliberate: it gives
 * `getProfile` an owner/friend/stranger distinction to test (§1.6) rather than
 * a rule that is the same for everyone.
 */
export type UserProfileDto = {
  readonly id: string;
  readonly displayName: string;
  /**
   * `user.image` — the fallback picture (an OAuth avatar, or one set by URL).
   * Never shown as is when {@link avatarFileId} is set: every resolver goes
   * through the API's one avatar helper (MC-avatar, L17).
   */
  readonly avatarUrl: string | null;
  /** SV-D: the uploaded profile picture, presigned at read; wins over `avatarUrl`. */
  readonly avatarFileId: string | null;
  readonly locale: string | null;
  /** Owner or admin only; `null` for every other viewer. */
  readonly email: string | null;
};

/**
 * The Me hub's counts (X18). Each is the viewer's own, decided from their own
 * rows only:
 *
 * - `bottles` — bottles still in a cellar they created or co-own (D13, the
 *   number `CellarsCollectionActor.stats` and every cellar card count);
 * - `logs` — drink-log entries about them (`check_ins.user_id`), with or
 *   without a bottle (X02) — the item page's "Your log", summed;
 * - `places` — distinct places they have been: marked visited, or named on
 *   one of their logs; a place under review someone else created is left out
 *   (X27);
 * - `tierLists` — tier lists they created, whatever their privacy;
 * - `ratings` — distinct items they have scored, on a review or a log (the
 *   items `TasteActor.profile`'s `ratingCount` counts for its own viewer),
 *   read without the model, so Me needn't ask the taste profile (H5-60).
 */
export type UserCountsDto = {
  readonly bottles: number;
  readonly logs: number;
  readonly places: number;
  readonly tierLists: number;
  readonly ratings: number;
};

export type SetAvatarInput = {
  readonly fileId: string;
};

/**
 * H-119 / FR-21: account-level settings. `defaultCellarPrivacy` is the
 * privacy `CellarActor.create` gives a new cellar when none is asked for;
 * changing it never rewrites an existing cellar.
 */
export type UserSettingsDto = {
  readonly defaultCellarPrivacy: PermissionType;
};

export type SetDefaultCellarPrivacyInput = {
  readonly privacy: PermissionType;
};

/** The mutable half. Every field is optional; omitted means unchanged. */
export type UpdateProfileInput = {
  readonly displayName?: string;
  readonly avatarUrl?: string | null;
  readonly locale?: string | null;
};

/* -------------------------------------------------------------------------- */
/* Friends                                                                     */
/* -------------------------------------------------------------------------- */

/** One entry of `UserActor.friends` — the *other* user, and when it started. */
export type FriendDto = {
  readonly profile: UserProfileDto;
  /** ISO-8601. `friends.created_at` of whichever row this actor can see. */
  readonly since: string;
};

/**
 * Relative to the actor's own user, never to the row: `friend_requests.user_id`
 * is always the requester, so a row is `OUTGOING` for the requester's actor and
 * `INCOMING` for the recipient's.
 */
export const FRIEND_REQUEST_DIRECTIONS = ["INCOMING", "OUTGOING"] as const;
export type FriendRequestDirection = (typeof FRIEND_REQUEST_DIRECTIONS)[number];

export type FriendRequestDto = {
  readonly id: string;
  /** `friend_requests.user_id`. */
  readonly requesterId: string;
  /** `friend_requests.friend_id`. */
  readonly recipientId: string;
  readonly status: FriendRequestStatus;
  readonly direction: FriendRequestDirection;
  /** The user on the other end, from this actor's point of view. */
  readonly otherUser: UserProfileDto;
};

/**
 * The outbox payload for `confirmFriendship`.
 *
 * §1.7 writes this call as `confirmFriendship(system, recipientId)`. It cannot
 * be a bare id: `enqueueOutbox` types `payload` as `Record<string, unknown>`
 * and `OutboxActor.deliver` invokes exactly `method(systemCtx, payload)`, so
 * the second argument is always one JSON object.
 */
export type ConfirmFriendshipPayload = {
  /** The user who accepted — the *other* side of the friendship. */
  readonly friendId: string;
  /**
   * The `friend_requests` row to close. Absent for a hand-driven repair, and
   * for an accepted friend invite (X17), where there was no request — the
   * receiving actor closes any pending request between the two either way.
   */
  readonly requestId?: string;
};

/**
 * What `confirmFriendship` reports, so a re-delivery is *observably* a no-op
 * rather than merely believed to be one.
 */
export type ConfirmFriendshipResult = {
  /** `true` on the delivery that actually inserted the requester's row. */
  readonly friendRowInserted: boolean;
  /** `true` on the delivery that actually deleted the `friend_requests` row. */
  readonly requestClosed: boolean;
  /** The `outbox` row that carried this call, or `null` if invoked directly. */
  readonly outboxRowId: string | null;
};

/** The payload of both `removeFriendOtherSide` and `withdrawFriendRequest`. */
export type OtherSidePayload = {
  /** The user on the other end, from the receiving actor's point of view. */
  readonly friendId: string;
};

export type AcceptFriendRequestResult = {
  readonly requestId: string;
  /** The requester — the actor the outbox row targets. */
  readonly friendId: string;
  /** `true` when this call inserted the recipient's `friends` row. */
  readonly friendRowInserted: boolean;
  /** The `outbox` row that will carry `confirmFriendship`. */
  readonly outboxRowId: string;
};

/* -------------------------------------------------------------------------- */
/* Favorites and place interactions                                            */
/* -------------------------------------------------------------------------- */

/**
 * `setFavorite`'s answer. A `set`, not a toggle (wave B hardening): the
 * caller names the state it wants, so a retried request — or one whose
 * answer was lost — lands on the same state instead of flipping it back.
 */
export type SetFavoriteResult = {
  readonly ref: ItemRef;
  /** State *after* the call. */
  readonly favorited: boolean;
  /** False when the state already was what was asked — a repeat or a retry. */
  readonly changed: boolean;
};

/**
 * One `user_place_interactions` row.
 *
 * `visitCount` is **not** an input anywhere: §2.1 — "visit count is computed
 * here, never client-supplied". Today the browser reads it, adds one and posts
 * it back; that ends with this actor.
 */
export type PlaceInteractionDto = {
  readonly id: string;
  readonly placeId: string;
  readonly isFavorite: boolean;
  readonly isVisited: boolean;
  readonly wantToVisit: boolean;
  readonly rating: number | null;
  readonly notes: string | null;
  readonly tags: readonly string[];
  /** ISO-8601, or `null` if never marked visited. */
  readonly lastVisitedAt: string | null;
  readonly visitCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** Everything a client may say about a place. Note the absence of `visitCount`. */
export type RecordPlaceInteractionInput = {
  readonly placeId: string;
  readonly isFavorite?: boolean;
  readonly isVisited?: boolean;
  readonly wantToVisit?: boolean;
  /** 1–5, per the table's own check constraint. `null` clears it. */
  readonly rating?: number | null;
  readonly notes?: string | null;
  readonly tags?: readonly string[] | null;
};

/* -------------------------------------------------------------------------- */
/* Want to try (X08 — the "Save" verb of D27)                                  */
/* -------------------------------------------------------------------------- */

/**
 * What a "Want to try" can name. Items and recipes are rows in `want_to_try`;
 * a place is `user_place_interactions.want_to_visit` (D11 revives that column
 * rather than keeping the same fact twice), so all three answer through one
 * `UserActor` call and one GraphQL mutation.
 */
export const WANT_TO_TRY_KINDS = ["ITEM", "RECIPE", "PLACE"] as const;
export type WantToTryKind = (typeof WANT_TO_TRY_KINDS)[number];

export const isWantToTryKind = (value: unknown): value is WantToTryKind =>
  typeof value === "string" &&
  (WANT_TO_TRY_KINDS as readonly string[]).includes(value);

export type WantToTryTarget =
  | { readonly kind: "ITEM"; readonly item: ItemRef }
  | { readonly kind: "RECIPE"; readonly recipeId: string }
  | { readonly kind: "PLACE"; readonly placeId: string };

/**
 * One stable string per target — `wine:<uuid>` (the `ItemActor` id),
 * `recipe:<uuid>`, `place:<uuid>` — so a batch answer can be a set of keys,
 * the shape `favoriteStates` already uses.
 */
export const wantToTryKey = (target: WantToTryTarget): string => {
  switch (target.kind) {
    case "ITEM":
      return itemActorId(target.item);
    case "RECIPE":
      return `recipe:${target.recipeId}`;
    case "PLACE":
      return `place:${target.placeId}`;
  }
};

/** The inverse of {@link wantToTryKey}; `null` for anything else. */
export const parseWantToTryKey = (key: string): WantToTryTarget | null => {
  const separator = key.indexOf(":");
  if (separator < 1) return null;
  const head = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if (id.length === 0) return null;
  if (head === "recipe") return { kind: "RECIPE", recipeId: id };
  if (head === "place") return { kind: "PLACE", placeId: id };
  const type = head.toUpperCase();
  return isItemType(type) ? { kind: "ITEM", item: { type, id } } : null;
};

/** One row of the viewer's list, newest first. */
export type WantToTryEntryDto = {
  readonly target: WantToTryTarget;
  /**
   * ISO-8601. For a place this is the interaction row's `updatedAt`: the
   * column carries no time of its own, so a later visit or rating moves it.
   */
  readonly savedAt: string;
};

/**
 * ux-c L08: the viewer's own steep (tea) or brew (coffee) numbers for one item
 * (`item_brew_prefs`). Each is the user's override of the "typical" table
 * row the client draws (L3); `null` keeps the table's number. Owner-only:
 * nobody else's prefs are readable or writable, and asking for them answers
 * exactly like an item that does not exist.
 */
export type BrewPrefsDto = {
  readonly item: ItemRef;
  /** Water temperature, °C, 1–100. */
  readonly waterTempC: number | null;
  /** First steep / total brew time, seconds, > 0. */
  readonly steepSeconds: number | null;
  /** Leaf or ground coffee, grams, > 0. */
  readonly doseGrams: number | null;
  /** Water, millilitres, > 0. */
  readonly waterMl: number | null;
  readonly updatedAt: string;
};

/** Brew-pref item types: a steep guide on a tea, a brew guide on a coffee. */
export const BREW_PREF_ITEM_TYPES = ["TEA", "COFFEE"] as const;

/** The four overrides; each `null` clears that one (all `null` removes the row). */
export type SetBrewPrefsInput = {
  readonly item: ItemRef;
  readonly waterTempC: number | null;
  readonly steepSeconds: number | null;
  readonly doseGrams: number | null;
  readonly waterMl: number | null;
};

export type SetWantToTryResult = {
  readonly target: WantToTryTarget;
  /** State *after* the call. */
  readonly wantToTry: boolean;
  /** False when the state already was what was asked — a repeat or a retry. */
  readonly changed: boolean;
};

/* -------------------------------------------------------------------------- */
/* Bar pantry (D23) and recipe Love (D9)                                       */
/* -------------------------------------------------------------------------- */

export type SetBarPantryItemInput = {
  /** One of `PANTRY_KINDS`. */
  readonly kind: BarKind;
  /** `true` turns the toggle on (a row), `false` off (no row). */
  readonly have: boolean;
};

export type BarPantryItemDto = {
  readonly kind: BarKind;
  readonly have: boolean;
};

/** `setRecipeLove`'s answer — a `set`, for `SetFavoriteResult`'s reason. */
export type SetRecipeLoveResult = {
  readonly recipeId: string;
  /** State *after* the call. */
  readonly loved: boolean;
  /** False when the state already was what was asked — a repeat or a retry. */
  readonly changed: boolean;
};

/* -------------------------------------------------------------------------- */
/* The actor                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * `UserActor(userId)` — entity actor, §2.1.
 *
 * Three of these methods take a `system` ctx and are reachable only from the
 * outbox: `confirmFriendship`, `removeFriendOtherSide`, `withdrawFriendRequest`.
 * They are declared here because the descriptor's interface is the contract,
 * but `services/api` can never call them — `makeActorClient` refuses to bind a
 * `system` ctx (§1.6), so a request-built proxy always passes `user`/`admin`
 * and each method rejects that.
 */
export type UserActorInterface = {
  getProfile(ctx: Ctx): Promise<UserProfileDto>;
  /**
   * N07/D25: what this deployment's AI can do, behind `viewer.aiCapabilities`,
   * so a client hides a feature the configured provider genuinely cannot serve
   * instead of offering it and refusing. Process-wide — the viewer's own actor
   * answers only because `viewer` is where a client asks. Self only.
   */
  aiCapabilities(ctx: Ctx): Promise<AiCapabilities>;
  updateProfile(ctx: Ctx, input: UpdateProfileInput): Promise<UserProfileDto>;
  /**
   * SV-D (MC-avatar). Self only. `fileId` must be a verified
   * {@link AVATAR_FILE_KIND} upload of the viewer's own: anyone else's file is
   * `NotFoundError` (it is not theirs to name), the wrong kind
   * `ValidationError`, an unverified one `ConflictError` (finish the upload).
   */
  setAvatar(ctx: Ctx, input: SetAvatarInput): Promise<UserProfileDto>;
  /** Self only. Clears the picture; the profile falls back to `user.image`. */
  removeAvatar(ctx: Ctx): Promise<UserProfileDto>;
  /**
   * H-119 / FR-21. Self only, read and write: a stranger (or friend) is
   * `ForbiddenError`. No settings row reads as PRIVATE, the column default.
   */
  settings(ctx: Ctx): Promise<UserSettingsDto>;
  /** Self only. New cellars only; existing cellars keep their privacy. */
  setDefaultCellarPrivacy(
    ctx: Ctx,
    input: SetDefaultCellarPrivacyInput,
  ): Promise<UserSettingsDto>;

  friends(ctx: Ctx, page: PageArgs): Promise<Page<FriendDto>>;
  friendRequests(
    ctx: Ctx,
    direction: FriendRequestDirection,
    page: PageArgs,
  ): Promise<Page<FriendRequestDto>>;

  sendFriendRequest(ctx: Ctx, friendId: string): Promise<FriendRequestDto>;
  acceptFriendRequest(
    ctx: Ctx,
    requestId: string,
  ): Promise<AcceptFriendRequestResult>;
  confirmFriendship(
    ctx: Ctx,
    payload: ConfirmFriendshipPayload,
  ): Promise<ConfirmFriendshipResult>;
  rejectFriendRequest(ctx: Ctx, requestId: string): Promise<boolean>;
  withdrawFriendRequest(ctx: Ctx, payload: OtherSidePayload): Promise<boolean>;
  removeFriend(ctx: Ctx, friendId: string): Promise<boolean>;
  removeFriendOtherSide(ctx: Ctx, payload: OtherSidePayload): Promise<boolean>;

  /**
   * X17 friend invites (`share.ts`). The viewer's own live invite, or `null`
   * if they never made one. Self only.
   */
  friendInvite(ctx: Ctx): Promise<FriendInviteDto | null>;
  /** The live invite, minted on first use — idempotent. Self only. */
  ensureFriendInvite(ctx: Ctx): Promise<FriendInviteDto>;
  /** A new secret; every earlier link stops working. Self only. */
  resetFriendInvite(ctx: Ctx): Promise<FriendInviteDto>;
  /**
   * On the **inviter's** actor: who sent this invite and where the viewer
   * stands with them. Anonymous allowed — the link's holder was given it.
   * `NotFoundError` for a wrong or rotated secret, the same as for a user
   * who does not exist.
   */
  previewFriendInvite(
    ctx: Ctx,
    secret: string,
  ): Promise<FriendInvitePreviewDto>;
  /**
   * On the **invitee's** (the viewer's own) actor: become friends with the
   * inviter. Inserts the viewer's `friends` row and, through the outbox, the
   * inviter's (`confirmFriendship`, §1.7) — the same two-sided write as
   * accepting a request. Idempotent: already friends writes nothing.
   */
  acceptFriendInvite(
    ctx: Ctx,
    input: AcceptFriendInviteInput,
  ): Promise<AcceptFriendInviteResult>;

  favorites(ctx: Ctx, page: PageArgs): Promise<Page<ItemRef>>;
  /**
   * Which of `refs` the viewer has favourited, as `ItemActor` ids
   * (`wine:<uuid>`) — A7c (7), behind `Item.isFavorite`.
   *
   * **Takes a list on purpose.** A grid of twenty items asking one at a time
   * would be twenty sidecar hops, and Dapr runs one turn at a time per actor
   * id, so they would run in *series*. One call per request answers the whole
   * page from rows the actor already holds in memory.
   *
   * Returns the matching subset rather than an array of booleans aligned to
   * the input, so a caller cannot silently misread the answer if the two ever
   * disagree in length.
   */
  favoriteStates(
    ctx: Ctx,
    refs: readonly ItemRef[],
  ): Promise<readonly string[]>;
  /**
   * UI parity G6: how many users have favourited each of `refs` — the old
   * card's `item_favorites_aggregate.count`. Answered by the viewer's own actor
   * because `UserActor` is `item_favorites`' writer, so one call covers a page
   * of cards; the count spans **every** user's rows, which this actor does not
   * cache (§1.3) and so reads fresh. A count names nobody, so it widens nothing
   * the per-row "mine" rule hides. Same length and order as `refs`.
   */
  favoriteCounts(
    ctx: Ctx,
    refs: readonly ItemRef[],
  ): Promise<readonly number[]>;
  /**
   * Favourite an item, or stop. Idempotent — `set`, not `toggle`, as
   * `setWantToTry` is, so a retried request cannot flip it the wrong way.
   */
  setFavorite(
    ctx: Ctx,
    ref: ItemRef,
    favorited: boolean,
  ): Promise<SetFavoriteResult>;

  placeInteractions(
    ctx: Ctx,
    page: PageArgs,
  ): Promise<Page<PlaceInteractionDto>>;
  /** LISTS-3: the places you favorited and can still see. Self only. */
  favoritePlaces(ctx: Ctx, page: PageArgs): Promise<Page<PlaceInteractionDto>>;
  placeInteraction(
    ctx: Ctx,
    placeId: string,
  ): Promise<PlaceInteractionDto | null>;
  /**
   * UI parity G16 — the viewer's rows for a page of places, behind
   * `Place.myInteraction` (the tier-list board's own rating, the map drawer's
   * saved/visited state). One call per request, answered from rows this actor
   * already holds, as `favoriteStates` is.
   *
   * Returns the matching subset — places the viewer never touched are simply
   * absent — rather than an array aligned to the input, for the reason
   * `favoriteStates` gives. Owner (or admin) only.
   */
  placeInteractionsFor(
    ctx: Ctx,
    placeIds: readonly string[],
  ): Promise<readonly PlaceInteractionDto[]>;
  recordPlaceInteraction(
    ctx: Ctx,
    input: RecordPlaceInteractionInput,
  ): Promise<PlaceInteractionDto>;

  /**
   * X08: the viewer's "Want to try" list — items, recipes and places together,
   * newest first, optionally narrowed to `kinds` (omitted, `null` or empty:
   * all three). Owner (or admin) only: a wish list is not friends-visible.
   */
  wantToTry(
    ctx: Ctx,
    page: PageArgs,
    kinds?: readonly WantToTryKind[] | null,
  ): Promise<Page<WantToTryEntryDto>>;
  /**
   * Which of `targets` are on the list, as {@link wantToTryKey}s — the
   * matching subset, for the reason `favoriteStates` gives. One call per
   * request behind `Item.isWantToTry` / `Recipe.isWantToTry`, answered from
   * rows this actor already holds.
   */
  wantToTryStates(
    ctx: Ctx,
    targets: readonly WantToTryTarget[],
  ): Promise<readonly string[]>;
  /**
   * Put a target on the list or take it off. Idempotent — `set`, not
   * `toggle`, so an Undo or a retried request cannot flip it the wrong way.
   */
  setWantToTry(
    ctx: Ctx,
    target: WantToTryTarget,
    wantToTry: boolean,
  ): Promise<SetWantToTryResult>;
  /** D23: the pantry toggles that are on. Self (or admin) only. */
  barPantry(ctx: Ctx): Promise<readonly BarKind[]>;
  /** D23: one toggle. Idempotent — setting what is already set is a no-op. */
  setBarPantryItem(
    ctx: Ctx,
    input: SetBarPantryItemInput,
  ): Promise<BarPantryItemDto>;

  /**
   * D9: which of `recipeIds` the viewer loves — the matching subset, as
   * `favoriteStates` answers, for the same reason. Self only.
   */
  recipeLoveStates(
    ctx: Ctx,
    recipeIds: readonly string[],
  ): Promise<readonly string[]>;
  /**
   * D9: Love replaces the recipe heart. Self only. Idempotent — `set`, not
   * `toggle`, so a retried request cannot flip it the wrong way.
   */
  setRecipeLove(
    ctx: Ctx,
    recipeId: string,
    loved: boolean,
  ): Promise<SetRecipeLoveResult>;
  /** Loved recipe ids, newest first. Self only. */
  lovedRecipes(ctx: Ctx, page: PageArgs): Promise<Page<string>>;
  /**
   * X15: the recipes this user wrote, newest change first — `drafts: true`
   * for the AI drafts waiting on review, `false` for the published ones,
   * omitted for both. Self only: a draft is nobody else's business, and
   * someone else's recipes are reached through search and their groups.
   */
  myRecipes(
    ctx: Ctx,
    page: PageArgs,
    drafts?: boolean | null,
  ): Promise<Page<string>>;
  /** X18: the Me hub's counts. Self (or admin, for their own) only. */
  counts(ctx: Ctx): Promise<UserCountsDto>;
  /**
   * ux-c L08: this user's brew prefs for one tea or coffee, or `null` when
   * they have none. Self only — anybody else, and an item that does not
   * exist, get the same `NotFound`.
   */
  brewPrefs(ctx: Ctx, item: ItemRef): Promise<BrewPrefsDto | null>;
  /** ux-c L08: replace this user's brew prefs for one item. Self only, as above. */
  setBrewPrefs(
    ctx: Ctx,
    input: SetBrewPrefsInput,
  ): Promise<BrewPrefsDto | null>;
  /**
   * qa2 PR 2: the id of this user's newest batch of the last day that touched
   * `cellarId` (or any), or `null`. Self only. `SET_DRAFTS` counts only when
   * `actions` names it (B11). Read the batch with `BottleBatchJobActor.get`.
   */
  lastBatch(ctx: Ctx, args: LastBatchArgs): Promise<string | null>;
  /**
   * qa2 PR 2, Drink tonight: put a drink away until 5 am, take it back, take
   * all back. Self only. Each answers how many are put away now.
   */
  skipTonight(ctx: Ctx, input: SkipTonightInput): Promise<number>;
  unskipTonight(ctx: Ctx, item: ItemRef): Promise<number>;
  clearTonightSkips(ctx: Ctx): Promise<number>;
};

export const UserActorDescriptor: ActorDescriptor<UserActorInterface> = {
  actorType: "UserActor",
  category: "entity",
  methods: {
    getProfile: {},
    aiCapabilities: {},
    updateProfile: {},
    setAvatar: {},
    removeAvatar: {},
    settings: {},
    setDefaultCellarPrivacy: {},
    friends: {},
    friendRequests: {},
    sendFriendRequest: {},
    acceptFriendRequest: {},
    confirmFriendship: {},
    rejectFriendRequest: {},
    withdrawFriendRequest: {},
    removeFriend: {},
    removeFriendOtherSide: {},
    friendInvite: {},
    ensureFriendInvite: {},
    resetFriendInvite: {},
    previewFriendInvite: {},
    acceptFriendInvite: {},
    favorites: {},
    favoriteStates: {},
    favoriteCounts: {},
    setFavorite: {},
    placeInteractions: {},
    favoritePlaces: {},
    placeInteraction: {},
    placeInteractionsFor: {},
    recordPlaceInteraction: {},
    wantToTry: {},
    wantToTryStates: {},
    setWantToTry: {},
    barPantry: {},
    setBarPantryItem: {},
    recipeLoveStates: {},
    setRecipeLove: {},
    lovedRecipes: {},
    myRecipes: {},
    counts: {},
    brewPrefs: {},
    setBrewPrefs: {},
    lastBatch: {},
    skipTonight: {},
    unskipTonight: {},
    clearTonightSkips: {},
  },
};
