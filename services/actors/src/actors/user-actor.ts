/**
 * `UserActor` — B4 (migration plan §2.1, §1.7, §3).
 *
 * Owns five tables, all of them scoped to *this* user:
 *
 *   - `friends` — rows where `user_id = me`
 *   - `friend_requests` — rows where `user_id = me` (i.e. the ones **I** sent)
 *   - `item_favorites` — rows where `user_id = me`
 *   - `user_place_interactions` — rows where `user_id = me`
 *   - `want_to_try` — rows where `user_id = me` (X08)
 *   - `friend_invites` — the one row where `user_id = me` (X17)
 *
 * Profile fields are not on that list: there is no `public.users` table, and
 * A6 moved identity to better-auth's `user` table in its own database
 * (`src/auth/README.md`). `getProfile`/`updateProfile` reach it through
 * `../lib/profile-store.ts`, which is the same constructor-seam trick
 * `FileActor` uses for the object store.
 *
 * ## The friend graph is two-sided, and that is the whole design
 *
 * `friends` is directed — one row per direction — and §1.2 is absolute: **no
 * actor writes another aggregate's rows, even inside a transaction.** A user is
 * an aggregate, so `UserActor(alice)` may not insert `friends(bob, alice)` even
 * though it knows exactly what that row should say. §1.7 spells out the
 * consequence:
 *
 * ```
 *   UserActor(recipient).acceptFriendRequest(user ctx, requestId)
 *     ├─ insert friends(recipient, requester)          ┐ one transaction
 *     └─ insert outbox → UserActor(requester)          ┘ (§1.4)
 *                          .confirmFriendship(system, { friendId: recipient })
 *
 *   … OutboxActor drains …
 *
 *   UserActor(requester).confirmFriendship(system ctx, payload)
 *     ├─ insert friends(requester, recipient)          ┐ one transaction
 *     └─ delete friend_requests(requester, recipient)  ┘
 * ```
 *
 * `rejectFriendRequest`/`withdrawFriendRequest` is the same shape for the same
 * reason.
 *
 * **`removeFriend` is the one documented exception, added by E2d.** A removal
 * cannot be eventually consistent the way an acceptance can: `isFriend` matches
 * either direction, so a half-delivered *acceptance* reads as "friends" (which
 * is the answer both parties want) while a half-delivered *removal* also reads
 * as "friends" (which is the answer nobody wants, and which target-stack
 * records as a fail-open security hazard). So `removeFriend` deletes **both**
 * rows in its own transaction and the outbox row becomes the other side's cache
 * invalidation. See that method's own comment for the measurement and the
 * trade-off; `TABLE_WRITERS` is unchanged, because the writer *class* is.
 *
 * **Every method the outbox can reach is idempotent on a unique key** (§8.4),
 * because delivery is at least once:
 *
 * | method | idempotent because |
 * |---|---|
 * | `confirmFriendship` | `insert … on conflict (friends_pkey) do nothing`, and the `delete` matches zero rows the second time |
 * | `removeFriendOtherSide` | deleting an absent row is a no-op — which after E2d is the *normal* case, the row having gone in `removeFriend`'s own transaction |
 * | `withdrawFriendRequest` | deleting an absent row is a no-op |
 *
 * Each returns whether it *actually* changed anything, so a test can prove the
 * second delivery did nothing rather than merely assert the row count.
 *
 * ## Reading both directions
 *
 * ## Friend invites (X17)
 *
 * A fifth owned table, `friend_invites`: at most one live invite secret per
 * user, minted by `ensureFriendInvite` and rotated by `resetFriendInvite`.
 * The link's token packs the inviter's id with that secret
 * (`packages/contracts/src/share.ts`), so `previewFriendInvite` runs on the
 * **inviter's** actor — anonymous allowed, since the holder of the link was
 * given it — and `acceptFriendInvite` on the **invitee's**, which reads the
 * inviter's row fresh (another key's row, like `#incomingRequests`) and then
 * makes the same two-sided write `acceptFriendRequest` does: its own
 * `friends` row now, the inviter's through the outbox's `confirmFriendship`.
 * A wrong or rotated secret is `NotFoundError` worded as a missing user, so a
 * guessed token learns nothing about who exists.
 *
 * ## Reading both directions
 *
 * Every friend decision here reads `friends` rows where `user_id = me` **or**
 * `friend_id = me`. Writing is one-sided; reading is not, and the difference
 * matters: between step 1 and step 2 above only one row exists, and a viewer
 * whose `isFriend` looked at one direction would flicker between "friends" and
 * "not friends" for as long as the outbox took. `packages/policy`'s `isFriend`
 * already matches either direction and needed no change for this. **Do not
 * "simplify" that to one direction** — `user-actor.test.ts` pins it.
 *
 * ## Only the rows this actor *writes* are cached
 *
 * §1.3 lets an actor cache its aggregate on activate, and §1.2 gives every
 * table exactly one writer. Together those mean an actor may cache only the
 * rows **it itself** writes — which for a `UserActor` is narrower than "the
 * tables `UserActor` writes", because the other side of every friendship is
 * written by a *different key of this same class*:
 *
 * | rows | written by | cached? |
 * |---|---|---|
 * | `friends(me, *)` | this actor | yes — `aggregate.ownFriends` |
 * | `friends(*, me)` | `UserActor(other)` | **no** — read fresh |
 * | `friend_requests(me, *)` | this actor | yes — `aggregate.outgoing` |
 * | `friend_requests(*, me)` | `UserActor(other)` | **no** — read fresh |
 * | `item_favorites`, `user_place_interactions`, `want_to_try` | this actor | yes |
 *
 * `TABLE_WRITERS` cannot express that distinction — it is keyed by table, and
 * `UserActor` really is the sole writer *class* of both tables — which is why
 * the B10 audit flagged the shape and left it. It then bit: `removeFriend`
 * deletes `friends(me, other)` and reloads **immediately**, long before the
 * outbox delivers `removeFriendOtherSide`, so a cached `friends(other, me)`
 * came straight back into the aggregate and the actor believed the friendship
 * survived *indefinitely* — `sendFriendRequest` answered "you are already
 * friends" against a database holding zero rows, while `FriendsCollectionActor`
 * (which queries fresh) correctly showed none. Two read paths, disagreeing
 * forever.
 *
 * So the reverse-direction rows are read **fresh, per call**, by `#snapshot()`
 * — B6's `RecipeGroupActor` and B10's `BarcodeActor` are the same fix. Two
 * indexed selects on a path nobody calls in a loop is the right price for not
 * being wrong.
 *
 * E2d turns that distinction around one last time: `removeFriend` now deletes
 * the reverse row too, so the only copy of it that can be stale afterwards is
 * the **other key's `ownFriends` cache**, which no read here consults. That is
 * what `removeFriendOtherSide`'s `reload()` is now for.
 *
 * ## No external calls
 *
 * §2.1: "**No AI or external call runs inside a `UserActor` turn** — a
 * multi-second call would block every other operation for that user." Nothing
 * here calls `fetch`, the sidecar, or an AI provider; the only awaits are
 * Postgres and the profile store's Postgres. `user-actor.test.ts` asserts that
 * statically against this file's own source.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import type {
  AcceptFriendInviteInput,
  AcceptFriendInviteResult,
  AcceptFriendRequestResult,
  ActorCategory,
  AiCapabilities,
  BarKind,
  BarPantryItemDto,
  BrewPrefsDto,
  ConfirmFriendshipPayload,
  ConfirmFriendshipResult,
  Ctx,
  FriendDto,
  FriendInviteDto,
  FriendInvitePreviewDto,
  FriendRequestDirection,
  FriendRequestDto,
  ItemRef,
  LastBatchArgs,
  OtherSidePayload,
  Page,
  PageArgs,
  PlaceInteractionDto,
  RecordPlaceInteractionInput,
  SetAvatarInput,
  SetBarPantryItemInput,
  SetBrewPrefsInput,
  SetDefaultCellarPrivacyInput,
  SetFavoriteResult,
  SetRecipeLoveResult,
  SetWantToTryResult,
  SkipTonightInput,
  UpdateProfileInput,
  UserActorInterface,
  UserCountsDto,
  UserProfileDto,
  UserSettingsDto,
  WantToTryEntryDto,
  WantToTryKind,
  WantToTryTarget,
} from "@cellar-assistant/contracts";
import {
  AVATAR_FILE_KIND,
  BATCH_ACTIONS,
  BATCH_UNDO_HOURS,
  BREW_PREF_ITEM_TYPES,
  CLOSED_ONBOARDING_STATUSES,
  ConflictError,
  DRAFT_FINISH_INDEX,
  ForbiddenError,
  formatInviteToken,
  isBatchAction,
  isInviteSecret,
  isItemType,
  isPantryKind,
  isWantToTryKind,
  itemActorId,
  LAST_BATCH_EXCEPT_MAX,
  NotFoundError,
  offsetPage,
  PANTRY_KINDS,
  PERMISSION_TYPES,
  PROFILE_NOT_SHARED,
  requireReverseEdgeBatch,
  tonightEndsAt,
  UserActorDescriptor,
  ValidationError,
  wantToTryKey,
} from "@cellar-assistant/contracts";
import {
  barPantryItems,
  drinkTonightSkips,
  files,
  friendInvites,
  friendRequests,
  friends,
  itemBrewPrefs,
  itemFavorites,
  recipeFavorites,
  recipes,
  userPlaceInteractions,
  userSettings,
  user as userTable,
  wantToTry,
} from "@cellar-assistant/db";
import { and, eq, inArray, lte, or, sql } from "@cellar-assistant/db/orm";
import {
  canSeeProfile,
  type Friendship,
  isFriend,
  isOwner,
} from "@cellar-assistant/policy";
import type { ActorId, DaprClient } from "@dapr/dapr";
import {
  handleForId,
  isEmailShaped,
  MAX_DISPLAY_NAME,
} from "../auth/display-name.ts";
import { absentRow, EntityActorBase } from "../lib/actor-base.ts";
import { aiCapabilities } from "../lib/ai/capabilities.ts";
import { mayGoBackNow } from "../lib/batch/again.ts";
import { cellarOwnedBySql } from "../lib/cellar-ownership.ts";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import { deliveryOf } from "../lib/delivery.ts";
import { requirePrivileged, requireSignedIn } from "../lib/guards.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { ITEM_TABLES } from "../lib/item-bindings.ts";
import { enqueueOutbox } from "../lib/outbox.ts";
import { OUTBOX_TARGETS } from "../lib/outbox-targets.ts";
import type {
  ProfileFields,
  ProfilePatch,
  ProfileStore,
} from "../lib/profile-store.ts";
import { betterAuthProfileStore } from "../lib/profile-store.ts";
import { visibleRecipeIds } from "../lib/recipe-visibility.ts";
import {
  hiddenPlaceIds,
  placeIsVisible,
  placeRefVisibleSql,
} from "../lib/unshared-places.ts";
import { isUuid, requireUuid } from "../lib/uuid.ts";

export type FriendRow = typeof friends.$inferSelect;
export type FriendRequestRow = typeof friendRequests.$inferSelect;
export type FavoriteRow = typeof itemFavorites.$inferSelect;
export type PlaceInteractionRow = typeof userPlaceInteractions.$inferSelect;
export type WantToTryRow = typeof wantToTry.$inferSelect;
export type BarPantryRow = typeof barPantryItems.$inferSelect;
export type RecipeLoveRow = typeof recipeFavorites.$inferSelect;

/**
 * X15: how many of a user's own recipes `myRecipes` reads. A person's own
 * recipes are a handful — the cap keeps the read bounded (§1.5) without a
 * keyset for a list nobody pages past a screen or two of.
 */
const MY_RECIPES_CAP = 200;
export type FriendInviteRow = typeof friendInvites.$inferSelect;

/**
 * **Only the rows this actor writes** — see the module doc's "Only the rows
 * this actor *writes* are cached". The other side of a friendship or a request
 * belongs to another `UserActor` key and is read fresh by `#snapshot()`.
 */
export type UserAggregate = {
  /** `friends` where `user_id = me` — the direction this actor writes. */
  readonly ownFriends: readonly FriendRow[];
  /** `friend_requests` where `user_id = me` — the ones this actor may write. */
  readonly outgoing: readonly FriendRequestRow[];
  readonly favorites: readonly FavoriteRow[];
  readonly interactions: readonly PlaceInteractionRow[];
  /** `want_to_try` where `user_id = me` — items and recipes (X08). */
  readonly wishes: readonly WantToTryRow[];
  /** X14 / D23: pantry toggles that are on. */
  readonly pantry: readonly BarPantryRow[];
  /** X14 / D9: loved recipes. */
  readonly recipeLoves: readonly RecipeLoveRow[];
  /** `friend_invites` where `user_id = me` — at most one row (X17). */
  readonly invite: FriendInviteRow | null;
};

/** The owned rows plus a *fresh* read of the ones another key writes. */
type UserSnapshot = {
  /** Every `friends` row touching this user, in **both** directions. */
  readonly friendRows: readonly FriendRow[];
  /** The same rows as `packages/policy`'s `isFriend` wants them. */
  readonly friendships: readonly Friendship[];
  /** `friend_requests` where `user_id = me`, from the aggregate. */
  readonly outgoing: readonly FriendRequestRow[];
  /** `friend_requests` where `friend_id = me` — another key's rows, fresh. */
  readonly incoming: readonly FriendRequestRow[];
};

/** The Dapr actor type name — the class name `src/actors/registry.ts` registers. */
export const USER_ACTOR_TYPE = "UserActor";

/**
 * The refusal for the three outbox-delivered methods. `system` is constructed
 * only by `OutboxActor` and job actors and is not derivable from a request
 * (§1.6), so the only other caller `requirePrivileged` admits is an
 * administrator — the manual repair path for a dead-lettered handshake (see
 * the B4 report).
 */
const deliveredOnly = (method: string): string =>
  `UserActor.${method} is delivered by the outbox (§1.7); a request may ` +
  "never call it directly";

const MAX_NOTES = 4_000;
const MAX_TAGS = 25;

/** `item_favorites`' item arc (`../lib/item-arcs.ts`). */
const FAVORITES = ARCS.itemFavorites;

const favoriteValues = (userId: string, ref: ItemRef) => ({
  userId,
  ...FAVORITES.values(ref),
});

/**
 * `item_favorites.type` is a `STORED GENERATED` column over the six id columns
 * (A3's correction to §4), so it is always consistent with whichever one is
 * non-null — a row whose set column disagrees with it reads as no favourite.
 */
const favoriteRef = (row: FavoriteRow): ItemRef | null => {
  const ref = FAVORITES.refOf(row);
  return ref !== null && ref.type === row.type ? ref : null;
};

/** `want_to_try`'s item arc; the seventh column, `recipe_id`, is read beside it. */
const WISHES = ARCS.wantToTry;
const BREW_PREFS = ARCS.itemBrewPrefs;

type BrewPrefsRow = typeof itemBrewPrefs.$inferSelect;

const toBrewPrefsDto = (item: ItemRef, row: BrewPrefsRow): BrewPrefsDto => ({
  item,
  waterTempC: row.waterTempC,
  steepSeconds: row.steepSeconds,
  doseGrams: row.doseGrams,
  waterMl: row.waterMl,
  updatedAt: new Date(row.updatedAt).toISOString(),
});

/**
 * One override: absent or `null` clears it; otherwise a finite number inside
 * the table's check (`item_brew_prefs_*`), refused before Postgres would.
 */
const brewNumber = (
  value: unknown,
  what: string,
  {
    min,
    max,
    integer,
    positive,
  }: { min?: number; max?: number; integer?: boolean; positive?: boolean },
): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ValidationError(`${what} must be a number`);
  }
  if (integer === true && !Number.isInteger(value)) {
    throw new ValidationError(`${what} must be a whole number`);
  }
  // `positive` is the contract's and the DB check's "> 0" exactly (CB-2):
  // any value above zero, however small, and never zero itself.
  if (positive === true && !(value > 0)) {
    throw new ValidationError(`${what} must be more than 0`);
  }
  if (
    (min !== undefined && value < min) ||
    (max !== undefined && value > max)
  ) {
    throw new ValidationError(
      `${what} must be between ${min ?? "0"} and ${max ?? "any amount"}`,
    );
  }
  return value;
};

/** What a `want_to_try` row names; `null` only for a row its check forbids. */
const wishTarget = (row: WantToTryRow): WantToTryTarget | null => {
  if (row.recipeId !== null) return { kind: "RECIPE", recipeId: row.recipeId };
  const ref = WISHES.refOf(row);
  return ref === null ? null : { kind: "ITEM", item: ref };
};

/**
 * A target with its ids canonical (lower-case uuids) and its kind checked —
 * the cached rows are compared with `===`, so an upper-case id would miss an
 * existing row and fail on the unique constraint (the old `toggleFavorite` bug).
 */
const canonicalTarget = (target: WantToTryTarget): WantToTryTarget => {
  const kind: unknown = target?.kind;
  if (!isWantToTryKind(kind)) {
    throw new ValidationError(`not a want-to-try kind: ${String(kind)}`);
  }
  switch (target.kind) {
    case "ITEM": {
      const type: unknown = target.item?.type;
      if (typeof type !== "string" || !isItemType(type)) {
        throw new ValidationError(`not an item type: ${String(type)}`);
      }
      return {
        kind: "ITEM",
        item: { type, id: requireUuid(target.item.id, "item.id") },
      };
    }
    case "RECIPE":
      return {
        kind: "RECIPE",
        recipeId: requireUuid(target.recipeId, "recipeId"),
      };
    case "PLACE":
      return { kind: "PLACE", placeId: requireUuid(target.placeId, "placeId") };
  }
};

const iso = (value: Date | string | null): string | null => {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
};

const requiredIso = (value: Date | string | null): string =>
  iso(value) ?? new Date(0).toISOString();

/** F-71: how long a removed Want to try save can be put back in place. */
export const WISH_RESTORE_WINDOW_MS = 15 * 60 * 1000;

export class UserActor
  extends EntityActorBase<UserAggregate>
  implements UserActorInterface
{
  static readonly category: ActorCategory = UserActorDescriptor.category;

  readonly #profiles: ProfileStore;
  /**
   * F-71 (WALK-B-21): when each item or recipe this activation took off Want
   * to try in the last {@link WISH_RESTORE_WINDOW_MS} was first saved, by
   * key, so an Undo (`setWantToTry` back on) puts it back where it was in
   * the newest-first list rather than at the top. The actor's own state, as
   * the item actor keeps a removed review (F-148): nothing a caller sends can
   * set a `createdAt`, and a re-save after the window, or after the
   * activation is gone, is an ordinary new save.
   */
  readonly #removedWishes = new Map<
    string,
    { readonly createdAt: Date; readonly at: number }
  >();

  /**
   * The fourth, defaulted parameter is the profile seam — the same shape as
   * `FileActor`'s binding. Production gets better-auth's own database; the
   * test harness passes a fake, because it runs inside one rolled-back
   * transaction on the *main* database and has no second connection to give.
   */
  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    profiles: ProfileStore = betterAuthProfileStore(),
  ) {
    super(daprClient, id, db);
    this.#profiles = profiles;
  }

  /**
   * Leftovers 5 (L6, D24): every "no such user" this actor gives is one
   * key-free message, the one a refused profile gets everywhere
   * ({@link PROFILE_NOT_SHARED}). The base's wording names the key
   * (`UserActor(<key>) has no row`), so a missing uuid and a malformed id
   * answered in different bytes, and both differed from a hidden profile.
   * This covers the base's pre-turn refusal of a malformed key, a missing
   * row, a profile `canSeeProfile` hides, and a wrong invite secret.
   */
  protected override refuseAsAbsent(): never {
    throw new NotFoundError(PROFILE_NOT_SHARED);
  }

  /** Who may know this user exists: `canSeeProfile`, the one rule. */
  protected override canSee(ctx: Ctx, _aggregate: UserAggregate): boolean {
    return canSeeProfile(ctx, { userId: this.key });
  }

  /* ---------------------------------------------------------------------- */
  /* Activation                                                              */
  /* ---------------------------------------------------------------------- */

  protected async loadAggregate(id: string): Promise<UserAggregate | null> {
    // Dapr will happily activate `UserActor("nonsense")`; a non-uuid key would
    // otherwise reach Postgres as a failed cast rather than a `NotFound`.
    if (!isUuid(id)) return null;

    // Existence comes from the table the four owned tables' foreign keys point
    // at. X2 made that better-auth's `user`: one identity table, in this
    // database, so "exists" and "has a profile" are now the same row rather
    // than two rows in two databases that could disagree.
    const [exists] = await this.db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.id, id));
    if (exists === undefined) return null;

    // Only `user_id = me`, in both cases: the mirrored rows are another
    // `UserActor` key's to write, so caching them here goes stale with nothing
    // to invalidate it (module doc). `#snapshot()` reads those fresh.
    const [
      ownFriends,
      outgoing,
      favoriteRows,
      interactionRows,
      wishRows,
      pantryRows,
      recipeLoveRows,
      inviteRows,
    ] = await Promise.all([
      this.db.select().from(friends).where(eq(friends.userId, id)),
      this.db
        .select()
        .from(friendRequests)
        .where(eq(friendRequests.userId, id)),
      this.db.select().from(itemFavorites).where(eq(itemFavorites.userId, id)),
      this.db
        .select()
        .from(userPlaceInteractions)
        .where(eq(userPlaceInteractions.userId, id)),
      this.db.select().from(wantToTry).where(eq(wantToTry.userId, id)),
      this.db
        .select()
        .from(barPantryItems)
        .where(eq(barPantryItems.userId, id)),
      this.db
        .select()
        .from(recipeFavorites)
        .where(eq(recipeFavorites.userId, id)),
      this.db.select().from(friendInvites).where(eq(friendInvites.userId, id)),
    ]);

    return {
      ownFriends,
      outgoing,
      favorites: favoriteRows,
      interactions: interactionRows,
      wishes: wishRows,
      pantry: pantryRows,
      recipeLoves: recipeLoveRows,
      invite: inviteRows[0] ?? null,
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Fresh reads of the rows another actor key writes                        */
  /* ---------------------------------------------------------------------- */

  /**
   * Every `friends` row touching this user, in **both** directions, read
   * fresh.
   *
   * The owned half is fresh too, not the aggregate's copy: `removeFriend`
   * on the other side deletes this user's row in its own transaction, and
   * this activation only hears of it when the outbox delivers
   * `removeFriendOtherSide`. A check made in that window read the deleted
   * row and answered "already friends". An invite accepted then wrote
   * nothing, and the friendship never reached the inviter (FR-11,
   * m06-share). Still not cached, per the module doc's "Only the rows this
   * actor *writes* are cached": another actor deletes these rows as well.
   */
  async #friendRows(): Promise<readonly FriendRow[]> {
    this.requireAggregate();
    return await this.db
      .select()
      .from(friends)
      .where(or(eq(friends.userId, this.key), eq(friends.friendId, this.key)));
  }

  /**
   * `friend_requests` addressed to me. `friend_requests.user_id` is the
   * requester, so every one of these rows is written — and cancelled — by
   * `UserActor(requester)`. Read fresh, for the same reason.
   */
  async #incomingRequests(): Promise<readonly FriendRequestRow[]> {
    return await this.db
      .select()
      .from(friendRequests)
      .where(eq(friendRequests.friendId, this.key));
  }

  /** The owned rows plus both fresh reads, in parallel. */
  async #snapshot(): Promise<UserSnapshot> {
    const { outgoing } = this.requireAggregate();
    const [friendRows, incoming] = await Promise.all([
      this.#friendRows(),
      this.#incomingRequests(),
    ]);
    return {
      friendRows,
      friendships: friendRows.map((row) => ({
        userId: row.userId,
        friendId: row.friendId,
      })),
      outgoing,
      incoming,
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Profile                                                                 */
  /* ---------------------------------------------------------------------- */

  /**
   * Visible to any signed-in user — §1.6: "For catalog data the stranger case
   * is 'any signed-in user'; the test still exists." `email` is the part that
   * is *not* catalog data and is returned only to the owner or an admin, which
   * is what gives this method a real owner/friend/stranger distinction.
   */
  async getProfile(ctx: Ctx): Promise<UserProfileDto> {
    // Signed in first: the other order told an anonymous caller NotFound for
    // an id that names nobody and Forbidden for one that does (leftovers 5).
    requireSignedIn(ctx, "view a profile");
    await this.requireVisible(ctx);
    return this.#toProfile(ctx, await this.#profileFields(this.key));
  }

  /**
   * N07/D25: the process's AI capabilities (`lib/ai/capabilities.ts`), for
   * `viewer.aiCapabilities`. Not secret, but asked only of one's own actor —
   * `viewer` is the only place a client reads it, and refusing everyone else
   * keeps this from activating a stranger's actor for no reason.
   */
  async aiCapabilities(ctx: Ctx): Promise<AiCapabilities> {
    this.requireAggregate();
    this.#requireSelf(ctx, "read these capabilities");
    return aiCapabilities();
  }

  /** Owner (or admin) only. Proxies to better-auth's `user` table. */
  async updateProfile(
    ctx: Ctx,
    input: UpdateProfileInput,
  ): Promise<UserProfileDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "update this profile");

    const patch: UpdateProfileInput = {};
    if (input.displayName !== undefined) {
      const displayName = input.displayName.trim();
      if (displayName.length === 0) {
        throw new ValidationError("displayName must not be empty");
      }
      if (displayName.length > MAX_DISPLAY_NAME) {
        throw new ValidationError(
          `displayName must be at most ${MAX_DISPLAY_NAME} characters`,
        );
      }
      // W4 security F2: the display name is shown to every signed-in viewer
      // and the email is not, so the name may not carry one. The same rule as
      // sign-up and better-auth's /update-user (`../auth/display-name.ts`);
      // this is the one writer of `user.name` that is not better-auth.
      if (isEmailShaped(displayName)) {
        throw new ValidationError(
          "displayName must not be an email address: it is shown to other users, and your email is not",
        );
      }
      Object.assign(patch, { displayName });
    }
    if (input.avatarUrl !== undefined) {
      Object.assign(patch, { avatarUrl: normaliseUrl(input.avatarUrl) });
    }
    if (input.locale !== undefined) {
      Object.assign(patch, { locale: normaliseLocale(input.locale) });
    }
    if (Object.keys(patch).length === 0) {
      throw new ValidationError("updateProfile was given nothing to change");
    }

    const updated = await this.#profiles.update(this.key, patch);
    if (updated === null) {
      throw new NotFoundError(`user ${this.key} has no profile row`);
    }
    return this.#toProfile(ctx, updated);
  }

  /**
   * SV-D (MC-avatar, L17): the profile picture is a file id, presigned at
   * read. Only a verified `avatar` upload of this user's own may be named.
   */
  async setAvatar(ctx: Ctx, input: SetAvatarInput): Promise<UserProfileDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "set this profile picture");
    const id = requireUuid(input.fileId, "fileId");
    const [file] = await this.db
      .select({
        uploadedBy: files.uploadedBy,
        verifiedAt: files.verifiedAt,
        kind: sql<string | null>`${files.metadata} ->> 'kind'`,
      })
      .from(files)
      .where(eq(files.id, id));
    // Someone else's file is answered exactly like a missing one: `files`
    // rows are private to their uploader (`FileActor.canSee`), so naming one
    // must not tell the caller it exists.
    if (file === undefined || file.uploadedBy !== this.key) {
      throw new NotFoundError(`file ${id} not found`);
    }
    if (file.kind !== AVATAR_FILE_KIND) {
      throw new ValidationError(
        `file ${id} is not a profile picture upload (kind "${AVATAR_FILE_KIND}")`,
      );
    }
    if (file.verifiedAt === null) {
      throw new ConflictError(
        `file ${id} is not verified yet — finish the upload first`,
      );
    }
    return this.#writeProfile(ctx, { avatarFileId: id });
  }

  /** SV-D: clear the picture; `avatarUrl` falls back to `user.image`. */
  async removeAvatar(ctx: Ctx): Promise<UserProfileDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "remove this profile picture");
    return this.#writeProfile(ctx, { avatarFileId: null });
  }

  /** H-119 / FR-21: self only. No row is the column default, PRIVATE. */
  async settings(ctx: Ctx): Promise<UserSettingsDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "read these settings");
    const [row] = await this.db
      .select({ privacy: userSettings.defaultCellarPrivacy })
      .from(userSettings)
      .where(eq(userSettings.userId, this.key));
    return { defaultCellarPrivacy: row?.privacy ?? "PRIVATE" };
  }

  /**
   * H-119 / FR-21: self only. The default a NEW cellar takes when created
   * without a privacy (`CellarActor.create`); no existing cellar is touched.
   */
  async setDefaultCellarPrivacy(
    ctx: Ctx,
    input: SetDefaultCellarPrivacyInput,
  ): Promise<UserSettingsDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "change these settings");
    const privacy = input.privacy;
    if (!(PERMISSION_TYPES as readonly string[]).includes(privacy)) {
      throw new ValidationError(
        `not a cellar privacy: ${JSON.stringify(privacy)}`,
      );
    }
    await this.tx(async (tx) => {
      await tx
        .insert(userSettings)
        .values({ userId: this.key, defaultCellarPrivacy: privacy })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: { defaultCellarPrivacy: privacy },
        });
    });
    return { defaultCellarPrivacy: privacy };
  }

  async #writeProfile(ctx: Ctx, patch: ProfilePatch): Promise<UserProfileDto> {
    const updated = await this.#profiles.update(this.key, patch);
    if (updated === null) {
      throw new NotFoundError(`user ${this.key} has no profile row`);
    }
    return this.#toProfile(ctx, updated);
  }

  /* ---------------------------------------------------------------------- */
  /* Friends — reads                                                         */
  /* ---------------------------------------------------------------------- */

  /**
   * The friend list, to the owner and to the viewer's own friends. A stranger
   * gets `Forbidden`: who you know is not catalog data.
   *
   * Paged in memory over `#friendRows()` — the owned half from the activation
   * cache, the mirrored half read fresh, because the mirrored half is written
   * by another `UserActor` key (module doc).
   */
  async friends(ctx: Ctx, page: PageArgs): Promise<Page<FriendDto>> {
    this.requireAggregate();
    const friendRows = await this.#friendRows();
    this.#requireSelfOrFriend(ctx, friendRows, "view this friend list");

    const ordered = [...friendRows]
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          this.#otherSide(a).localeCompare(this.#otherSide(b)),
      )
      .map((row) => ({ otherId: this.#otherSide(row), since: row.createdAt }));

    // Both directions are loaded, so a fully-formed friendship appears twice.
    const seen = new Set<string>();
    const unique: typeof ordered = [];
    for (const entry of ordered) {
      if (seen.has(entry.otherId)) continue;
      seen.add(entry.otherId);
      unique.push(entry);
    }

    const slice = offsetPage(unique, page);
    const profiles = await this.#profileMap(
      slice.entries.map((entry) => entry.node.otherId),
    );
    return {
      ...slice,
      entries: slice.entries.map((entry) => ({
        cursor: entry.cursor,
        node: {
          profile: this.#toProfile(
            ctx,
            profiles.get(entry.node.otherId) ??
              missingProfile(entry.node.otherId),
          ),
          since: requiredIso(entry.node.since),
        },
      })),
    };
  }

  /** Your inbox and your outbox are yours alone. Owner (or admin) only. */
  async friendRequests(
    ctx: Ctx,
    direction: FriendRequestDirection,
    page: PageArgs,
  ): Promise<Page<FriendRequestDto>> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these friend requests");

    // OUTGOING is this actor's own rows; INCOMING is the requester's, so it is
    // read fresh — a request the sender withdrew must not still be listed.
    const rows =
      direction === "OUTGOING"
        ? aggregate.outgoing
        : await this.#incomingRequests();
    const slice = offsetPage([...rows].sort(byId), page);
    const profiles = await this.#profileMap(
      slice.entries.map((entry) => this.#otherSide(entry.node)),
    );
    return {
      ...slice,
      entries: slice.entries.map((entry) => {
        const otherId = this.#otherSide(entry.node);
        return {
          cursor: entry.cursor,
          node: {
            id: entry.node.id,
            requesterId: entry.node.userId,
            recipientId: entry.node.friendId,
            status: entry.node.status,
            direction,
            otherUser: this.#toProfile(
              ctx,
              profiles.get(otherId) ?? missingProfile(otherId),
            ),
          },
        };
      }),
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Friends — the two-sided handshake                                       */
  /* ---------------------------------------------------------------------- */

  /**
   * Ask `friendId` to be friends. Writes `friend_requests(user_id = me)`,
   * which is the only friend-request row this actor owns.
   *
   * Four rejections, each with the error §8.3 asks for **and** a `reason`
   * discriminator, because all four otherwise share one `code` and a client
   * that wants to offer "Accept their request" instead of "Send request" would
   * be left substring-matching English prose (D8). Switch on `error.reason`:
   *
   *   - yourself → `Validation` / `CANNOT_FRIEND_SELF`
   *   - already a friend → `Conflict` / `ALREADY_FRIENDS`
   *   - my request is open → `Conflict` / `FRIEND_REQUEST_ALREADY_SENT`
   *   - *their* request is open → `Conflict` / `FRIEND_REQUEST_ALREADY_RECEIVED`
   *
   * The friendship and the incoming request are both read **fresh** here: they
   * are the other user's rows (module doc), and a stale "already friends" is
   * the exact bug D8 reproduced.
   */
  async sendFriendRequest(
    ctx: Ctx,
    requestedFriendId: string,
  ): Promise<FriendRequestDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "send a friend request as this user");
    // Canonical before any comparison (`../lib/uuid.ts`). Postgres reads
    // `ABC…` and `abc…` as one row, but every check below compares strings
    // against canonical ids (`this.key`, the friend rows), so an uppercase copy
    // of your own id used to pass the self check, the already-friends check
    // and both pending-request checks, and then insert.
    const friendId = requireUuid(requestedFriendId, "friendId");

    if (friendId === this.key) {
      throw new ValidationError(
        "you cannot send yourself a friend request",
        "CANNOT_FRIEND_SELF",
      );
    }
    const snapshot = await this.#snapshot();
    if (this.#areFriends(snapshot.friendships, friendId)) {
      throw new ConflictError(
        `you are already friends with ${friendId}`,
        "ALREADY_FRIENDS",
      );
    }
    const existing = [...snapshot.outgoing, ...snapshot.incoming].find(
      (row) => this.#otherSide(row) === friendId,
    );
    if (existing !== undefined) {
      throw existing.userId === this.key
        ? new ConflictError(
            `you already have a pending friend request to ${friendId}`,
            "FRIEND_REQUEST_ALREADY_SENT",
          )
        : new ConflictError(
            `${friendId} has already sent you a friend request; accept it instead`,
            "FRIEND_REQUEST_ALREADY_RECEIVED",
          );
    }
    if (!(await this.#userExists(friendId))) {
      throw new NotFoundError(`user ${friendId} not found`);
    }

    const [row] = await this.tx(async (tx) =>
      tx
        .insert(friendRequests)
        .values({ userId: this.key, friendId, status: "PENDING" })
        .returning(),
    );
    if (row === undefined) {
      throw new ConflictError(
        `a friend request from ${this.key} to ${friendId} already exists`,
        "FRIEND_REQUEST_ALREADY_SENT",
      );
    }
    await this.reload();

    const profile = await this.#profileFields(friendId);
    return {
      id: row.id,
      requesterId: row.userId,
      recipientId: row.friendId,
      status: row.status,
      direction: "OUTGOING",
      otherUser: this.#toProfile(ctx, profile),
    };
  }

  /**
   * Step 1 of §1.7, run on the **recipient's** actor.
   *
   * Inserts this user's own `friends` row and, in the same transaction, the
   * `outbox` row that will carry `confirmFriendship` to the requester. It does
   * **not** touch `friend_requests`: that row's `user_id` is the requester, so
   * only the requester's actor may close it — which is exactly what step 2
   * does.
   *
   * Idempotent on `friends_pkey`. Calling it again while the request is still
   * open enqueues a second `confirmFriendship`, which is itself idempotent —
   * and that is deliberate: it is the recovery path if the first outbox row
   * dead-letters. Once the requester has confirmed, the request row is gone and
   * a repeat call is a `NotFound`.
   */
  async acceptFriendRequest(
    ctx: Ctx,
    requestedId: string,
  ): Promise<AcceptFriendRequestResult> {
    this.requireAggregate();
    this.#requireSelf(ctx, "accept this friend request");
    const requestId = requireUuid(requestedId, "requestId");

    // Read the row fresh rather than from the activation cache: the requester's
    // actor deletes it from a different turn, and a stale cache would let this
    // one act on a request that is already closed.
    const request = await this.#request(requestId);
    if (request === undefined || request.friendId !== this.key) {
      throw new NotFoundError(
        `friend request ${requestId} is not addressed to you`,
      );
    }
    const requesterId = request.userId;

    const { inserted, outboxRowId: enqueued } = await this.tx(async (tx) => {
      const rows = await tx
        .insert(friends)
        .values({ userId: this.key, friendId: requesterId })
        .onConflictDoNothing()
        .returning({ userId: friends.userId });
      const id = await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["UserActor.confirmFriendship"],
        {
          targetId: requesterId,
          payload: {
            friendId: this.key,
            requestId,
          } satisfies ConfirmFriendshipPayload,
        },
        { attributeTo: ctx },
      );
      return { inserted: rows.length > 0, outboxRowId: id };
    });
    await this.reload();

    return {
      requestId,
      friendId: requesterId,
      friendRowInserted: inserted,
      outboxRowId: enqueued,
    };
  }

  /**
   * Step 2 of §1.7, run on the **requester's** actor, delivered by the outbox.
   *
   * @remarks §8.4 — naturally idempotent, on two unique keys rather than on the
   * outbox row id: the insert is `on conflict (friends_pkey) do nothing`, and
   * the delete matches zero rows once the request is gone. The returned flags
   * say which delivery did the work, so a re-delivery is observably a no-op.
   */
  async confirmFriendship(
    ctx: Ctx,
    payload: ConfirmFriendshipPayload,
  ): Promise<ConfirmFriendshipResult> {
    this.requireAggregate();
    requirePrivileged(ctx, deliveredOnly("confirmFriendship"));
    const friendId = requireUuid(payload?.friendId, "friendId");
    if (friendId === this.key) {
      throw new ValidationError("a user cannot be their own friend");
    }

    const result = await this.tx(async (tx) => {
      const inserted = await tx
        .insert(friends)
        .values({ userId: this.key, friendId })
        .onConflictDoNothing()
        .returning({ userId: friends.userId });
      const closed = await tx
        .delete(friendRequests)
        .where(
          and(
            eq(friendRequests.userId, this.key),
            eq(friendRequests.friendId, friendId),
          ),
        )
        .returning({ id: friendRequests.id });
      return {
        friendRowInserted: inserted.length > 0,
        requestClosed: closed.length > 0,
      };
    });
    await this.reload();

    return { ...result, outboxRowId: deliveryOf(ctx)?.outboxId ?? null };
  }

  /**
   * Decline an incoming request, or cancel one you sent — the frontend calls
   * both "delete the request" and the row is the same row either way.
   *
   * The two cases are not symmetric, because `friend_requests.user_id` is the
   * requester and only the requester's actor may write the row:
   *
   *   - **cancel** (I am the requester): delete it here, directly.
   *   - **decline** (I am the recipient): enqueue `withdrawFriendRequest` on
   *     the requester's actor. Nothing is deleted in this turn.
   *
   * Returns whether the row was deleted *in this turn* — `false` for a decline
   * means "handed to the outbox", not "nothing happened".
   */
  async rejectFriendRequest(ctx: Ctx, requestedId: string): Promise<boolean> {
    this.requireAggregate();
    this.#requireSelf(ctx, "reject this friend request");
    const requestId = requireUuid(requestedId, "requestId");

    const request = await this.#request(requestId);
    if (
      request === undefined ||
      (request.userId !== this.key && request.friendId !== this.key)
    ) {
      throw new NotFoundError(`friend request ${requestId} not found`);
    }

    if (request.userId === this.key) {
      const deleted = await this.tx(async (tx) =>
        tx
          .delete(friendRequests)
          .where(eq(friendRequests.id, requestId))
          .returning({ id: friendRequests.id }),
      );
      await this.reload();
      return deleted.length > 0;
    }

    await this.tx(async (tx) => {
      await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["UserActor.withdrawFriendRequest"],
        {
          targetId: request.userId,
          payload: { friendId: this.key } satisfies OtherSidePayload,
        },
        { attributeTo: ctx },
      );
    });
    return false;
  }

  /**
   * The system half of a decline: the requester's actor drops its own row.
   *
   * @remarks §8.4 — naturally idempotent: deleting an absent row is a no-op.
   */
  async withdrawFriendRequest(
    ctx: Ctx,
    payload: OtherSidePayload,
  ): Promise<boolean> {
    this.requireAggregate();
    requirePrivileged(ctx, deliveredOnly("withdrawFriendRequest"));
    const friendId = requireUuid(payload?.friendId, "friendId");

    const deleted = await this.tx(async (tx) =>
      tx
        .delete(friendRequests)
        .where(
          and(
            eq(friendRequests.userId, this.key),
            eq(friendRequests.friendId, friendId),
          ),
        )
        .returning({ id: friendRequests.id }),
    );
    await this.reload();
    return deleted.length > 0;
  }

  /**
   * End the friendship — **both rows, in one transaction** — and tell the other
   * side's activation to reload.
   *
   * ## Why this one statement crosses an aggregate boundary, and nothing else does
   *
   * Every other two-sided operation in this file writes one row and lets the
   * outbox write the mirror, because §1.2 forbids writing another aggregate's
   * rows. E2d measured what that costs a *removal* against the running stack
   * (`removeFriend` through `services/api`, `friends` polled straight from
   * Postgres): the mutation answered `RemoveFriendPayload {removed: true}` in
   * **7–9ms** while `friends(other, me)` was **still committed**, and because
   * `isFriend` matches *either* direction on purpose (module doc — do not
   * change that), every read path kept serving the friendship for another
   * **1977–1989ms**. `myFriends` — the query `/friends` actually runs — still
   * listed the removed friend until **1984–1996ms** after its own success, in
   * 4 runs out of 4. That is the cross-run flakiness `packages/e2e/fixtures/data.ts`
   * polls around, and the ~2s is not incidental: it is the outbox's own
   * `drain reminder every 2s`.
   *
   * After the change, the same script over 4 runs: zero rows at **+0–1ms**,
   * and `myFriends` clean at **+4–8ms** — one HTTP round trip, not a reminder
   * tick.
   *
   * The asymmetry is also a security hazard and not only a UI one —
   * target-stack's "a dead-lettered `removeFriendOtherSide` fails open": the
   * surviving row keeps `isFriend` true, so an unfriended person **retains
   * FRIENDS-visible access** until the mirror delete is delivered, and forever
   * if it dead-letters.
   *
   * Fixing it in the five read paths instead (`#friendRows` here,
   * `visibility.ts`, `CellarActor`, `TierListActor`,
   * `FriendsCollectionActor`) would put an outbox lookup on every visibility
   * read and leave a sixth path free to forget it. One delete cannot be
   * forgotten.
   *
   * This does **not** add a writer: `TABLE_WRITERS` names `UserActor` as the
   * sole writing *class* of `friends` and still does. What it gives up is
   * §1.2's finer "not another aggregate's rows", for a statement that is
   * idempotent, monotone (nothing here ever creates a `friends` row), and races
   * with nothing the other actor may write except the accept-during-removal
   * race that already existed.
   *
   * The outbox row **stays**, and its job changes: Bob's row is already gone,
   * so `removeFriendOtherSide` is now his activation's *invalidation*.
   * `UserActor(bob)` caches `friends(bob, *)` because it writes them (§1.3) and
   * a delete from here cannot invalidate that cache — but that method reloads
   * unconditionally, so delivery still does. That cached copy is the whole
   * residual window now, bounded by one actor's own aggregate instead of by
   * every read path in the system.
   */
  async removeFriend(ctx: Ctx, requestedFriendId: string): Promise<boolean> {
    this.requireAggregate();
    this.#requireSelf(ctx, "remove this friend");
    // Canonical: `#areFriends` compares strings, and `friendId` becomes the
    // outbox row's `targetId` — an actor key, which must be lowercase.
    const friendId = requireUuid(requestedFriendId, "friendId");

    if (!this.#areFriends(await this.#friendRows(), friendId)) {
      throw new NotFoundError(`you are not friends with ${friendId}`);
    }

    const deleted = await this.tx(async (tx) => {
      const rows = await tx
        .delete(friends)
        .where(
          or(
            and(eq(friends.userId, this.key), eq(friends.friendId, friendId)),
            and(eq(friends.userId, friendId), eq(friends.friendId, this.key)),
          ),
        )
        .returning({ userId: friends.userId });
      // Enqueued even when both rows were already gone: a half-removed
      // friendship is exactly the state this call is meant to finish, and the
      // other side's activation has to be told to reload either way.
      await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["UserActor.removeFriendOtherSide"],
        {
          targetId: friendId,
          payload: { friendId: this.key } satisfies OtherSidePayload,
        },
        { attributeTo: ctx },
      );
      return rows.length > 0;
    });
    await this.reload();
    return deleted;
  }

  /**
   * The system half of `removeFriend` — now its **backstop and cache
   * invalidation** rather than the delete that makes the removal true.
   *
   * `removeFriend` has already dropped both rows by the time this arrives, so
   * the delete below normally matches nothing and this returns `false`. It is
   * still the thing that calls `reload()` on the other side's activation, which
   * is the only stale copy left, and it still repairs a legacy half-state left
   * by an older `removeFriend`.
   *
   * And only a row older than the removal: one written after it belongs to a
   * newer friendship, which a late delivery must not undo (F-31).
   *
   * Deliberately still one-sided: a `system` ctx could delete both directions,
   * but widening it would make a redelivery that lands *after* the two have
   * re-friended destroy the new friendship's rows instead of one of them.
   *
   * @remarks §8.4 — naturally idempotent: deleting an absent row is a no-op.
   */
  async removeFriendOtherSide(
    ctx: Ctx,
    payload: OtherSidePayload,
  ): Promise<boolean> {
    this.requireAggregate();
    requirePrivileged(ctx, deliveredOnly("removeFriendOtherSide"));
    const friendId = requireUuid(payload?.friendId, "friendId");
    // F-31 (FR-11): only a row that predates the removal is the removal's to
    // delete. A delivery that lands after the two have re-friended (Alice
    // removes, then asks again and Bob accepts before this arrives) would
    // otherwise delete Bob's new row and leave the new friendship half-made.
    // The removal's moment is its outbox row's `created_at` — `removeFriend`'s
    // own transaction — which redeliveries keep; a direct privileged call
    // with no delivery is a removal made now.
    const outboxId = deliveryOf(ctx)?.outboxId ?? null;
    const removedAt =
      outboxId === null
        ? sql`clock_timestamp()`
        : sql`(select o.created_at from public.outbox o where o.id = ${outboxId}::uuid)`;

    const deleted = await this.tx(async (tx) =>
      tx
        .delete(friends)
        .where(
          and(
            eq(friends.userId, this.key),
            eq(friends.friendId, friendId),
            sql`${friends.createdAt} < ${removedAt}`,
          ),
        )
        .returning({ userId: friends.userId }),
    );
    await this.reload();
    return deleted.length > 0;
  }

  /* ---------------------------------------------------------------------- */
  /* Friend invites (X17)                                                    */
  /* ---------------------------------------------------------------------- */

  /** The viewer's own live invite, or `null`. Self only. */
  async friendInvite(ctx: Ctx): Promise<FriendInviteDto | null> {
    const { invite } = this.requireAggregate();
    this.#requireSelf(ctx, "read this invite link");
    return invite === null ? null : this.#toInviteDto(invite);
  }

  /**
   * The live invite, minted on first use. Idempotent: a second call returns
   * the same secret (`on conflict do nothing`, then the row that is there).
   */
  async ensureFriendInvite(ctx: Ctx): Promise<FriendInviteDto> {
    const { invite } = this.requireAggregate();
    this.#requireSelf(ctx, "create an invite link");
    if (invite !== null) return this.#toInviteDto(invite);
    await this.tx(async (tx) =>
      tx
        .insert(friendInvites)
        .values({ userId: this.key, secret: newInviteSecret() })
        .onConflictDoNothing(),
    );
    await this.reload();
    return this.#requireInvite();
  }

  /** A new secret in place of the old one: every earlier link stops working. */
  async resetFriendInvite(ctx: Ctx): Promise<FriendInviteDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "reset this invite link");
    const secret = newInviteSecret();
    await this.tx(async (tx) =>
      tx
        .insert(friendInvites)
        .values({ userId: this.key, secret })
        .onConflictDoUpdate({
          target: friendInvites.userId,
          set: { secret, createdAt: sql`now()` },
        }),
    );
    await this.reload();
    return this.#requireInvite();
  }

  /**
   * On the inviter's actor: who sent this invite, and where the viewer stands
   * with them. Anonymous allowed. A wrong or rotated secret is refused with
   * exactly the bytes a nonexistent user gets (`refuseAsAbsent`).
   *
   * The name shown is the display name every signed-in user already sees,
   * except one shaped like an email address (a pre-rule row), which becomes
   * the neutral handle instead.
   */
  async previewFriendInvite(
    ctx: Ctx,
    secret: string,
  ): Promise<FriendInvitePreviewDto> {
    const { invite } = this.requireAggregate();
    if (!secretMatches(invite, secret)) this.refuseAsAbsent();

    const profile = await this.#profileFields(this.key);
    const viewer = ctx.viewerId;
    let status: FriendInvitePreviewDto["status"];
    if (viewer === null) status = "SIGNED_OUT";
    else if (viewer === this.key) status = "OWN_INVITE";
    else {
      const { friendships } = await this.#snapshot();
      status = this.#areFriends(friendships, viewer)
        ? "ALREADY_FRIENDS"
        : "CAN_ACCEPT";
    }
    return {
      inviterId: this.key,
      inviterDisplayName: isEmailShaped(profile.displayName)
        ? handleForId(this.key)
        : profile.displayName,
      inviterAvatarUrl: profile.avatarUrl,
      status,
    };
  }

  /**
   * On the invitee's — the viewer's own — actor. Step 1 of §1.7, the same
   * shape as `acceptFriendRequest`, with the invite standing in for the
   * request: this user's `friends` row and the outbox row carrying
   * `confirmFriendship` to the inviter, in one transaction. A pending request
   * this user had sent the inviter is closed in the same transaction (it is
   * this actor's own row); one the inviter had sent is closed by
   * `confirmFriendship` on their side, as it always is.
   *
   * Idempotent: already friends (either direction, as `isFriend` reads it)
   * writes nothing and says so.
   */
  async acceptFriendInvite(
    ctx: Ctx,
    input: AcceptFriendInviteInput,
  ): Promise<AcceptFriendInviteResult> {
    this.requireAggregate();
    this.#requireSelf(ctx, "accept a friend invite as this user");
    const inviterId = requireUuid(input?.inviterId, "inviterId");

    // The inviter's row, read fresh: their actor rotates it in its own turns.
    const [invite] = await this.db
      .select()
      .from(friendInvites)
      .where(eq(friendInvites.userId, inviterId));
    if (!secretMatches(invite ?? null, input?.secret)) {
      throw absentRow(USER_ACTOR_TYPE, inviterId);
    }
    if (inviterId === this.key) {
      throw new ValidationError(
        "this is your own invite link",
        "CANNOT_FRIEND_SELF",
      );
    }

    const { friendships } = await this.#snapshot();
    if (this.#areFriends(friendships, inviterId)) {
      return { friendId: inviterId, becameFriends: false };
    }

    await this.tx(async (tx) => {
      await tx
        .insert(friends)
        .values({ userId: this.key, friendId: inviterId })
        .onConflictDoNothing();
      await tx
        .delete(friendRequests)
        .where(
          and(
            eq(friendRequests.userId, this.key),
            eq(friendRequests.friendId, inviterId),
          ),
        );
      await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["UserActor.confirmFriendship"],
        {
          targetId: inviterId,
          payload: { friendId: this.key } satisfies ConfirmFriendshipPayload,
        },
        { attributeTo: ctx },
      );
    });
    await this.reload();
    return { friendId: inviterId, becameFriends: true };
  }

  #requireInvite(): FriendInviteDto {
    const { invite } = this.requireAggregate();
    if (invite === null) {
      throw new ConflictError(
        `no invite row for ${this.key} after writing one`,
      );
    }
    return this.#toInviteDto(invite);
  }

  #toInviteDto(invite: FriendInviteRow): FriendInviteDto {
    return {
      token: formatInviteToken(this.key, invite.secret),
      createdAt: requiredIso(invite.createdAt),
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Favorites                                                               */
  /* ---------------------------------------------------------------------- */

  /** Owner (or admin) only — a favourites list is not shared with friends. */
  async favorites(ctx: Ctx, page: PageArgs): Promise<Page<ItemRef>> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these favourites");
    const refs = [...aggregate.favorites]
      .sort(byCreatedAtDesc)
      .map(favoriteRef)
      .filter((ref): ref is ItemRef => ref !== null);
    return offsetPage(refs, page);
  }

  /**
   * Which of `refs` this user has favourited, as `ItemActor` ids (A7c (7)).
   *
   * The batch is the point: `Item.isFavorite` is drawn once per card in a
   * grid, and one call per card would be one sidecar hop per card, run in
   * series because Dapr gives an actor id one turn at a time. `favorites` is
   * already in memory — this actor writes every one of those rows, which is
   * what makes caching them legal (§1.3) — so the whole page costs one call
   * and no query.
   */
  async favoriteStates(
    ctx: Ctx,
    refs: readonly ItemRef[],
  ): Promise<readonly string[]> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these favourites");
    if (!Array.isArray(refs)) {
      throw new ValidationError("favoriteStates takes a list of item refs");
    }

    const favorited = new Set<string>();
    for (const row of aggregate.favorites) {
      const ref = favoriteRef(row);
      if (ref !== null) favorited.add(itemActorId(ref));
    }

    const answer: string[] = [];
    for (const ref of refs) {
      if (typeof ref?.type !== "string" || !isItemType(ref.type)) {
        throw new ValidationError(`not an item type: ${String(ref?.type)}`);
      }
      const key = itemActorId({
        type: ref.type,
        id: requireUuid(ref.id, "ref.id"),
      });
      if (favorited.has(key)) answer.push(key);
    }
    return answer;
  }

  /**
   * UI parity G6 — how many users favourited each ref, aligned with `refs`.
   *
   * The viewer's own actor answers because this class is `item_favorites`'
   * one writer, and one call covers a whole page of cards (the alternative,
   * a call per item, is N sidecar hops for one number each). The count spans
   * every user's rows, and only this key's rows are cached (module doc), so it
   * is a fresh `group by` over the six item columns — one query, whatever the
   * page size. A count names nobody, so the per-row "mine" rule on
   * `item_favorites` is not widened; the item itself is catalog data any
   * signed-in viewer may read, which is the same bar `#requireSelf` sets here.
   */
  async favoriteCounts(
    ctx: Ctx,
    refs: readonly ItemRef[],
  ): Promise<readonly number[]> {
    this.requireAggregate();
    this.#requireSelf(ctx, "count favourites");
    if (!Array.isArray(refs)) {
      throw new ValidationError("favoriteCounts takes a list of item refs");
    }
    const keys = refs.map((ref) => {
      if (typeof ref?.type !== "string" || !isItemType(ref.type)) {
        throw new ValidationError(`not an item type: ${String(ref?.type)}`);
      }
      return { type: ref.type, id: requireUuid(ref.id, "ref.id") };
    });
    if (keys.length === 0) return [];

    const arc = ARCS.itemFavorites;
    const byType = new Map<ItemRef["type"], string[]>();
    for (const key of keys) {
      byType.set(key.type, [...(byType.get(key.type) ?? []), key.id]);
    }
    const rows = await this.db
      .select({
        itemId: sql<string>`${arc.idExpr()}`,
        count: sql<number>`count(*)::int`,
      })
      .from(itemFavorites)
      .where(
        or(
          ...[...byType.entries()].map(([type, ids]) =>
            inArray(arc.columns[type], ids),
          ),
        ),
      )
      .groupBy(sql`${arc.idExpr()}`);

    const counts = new Map(rows.map((row) => [row.itemId, Number(row.count)]));
    return keys.map((key) => counts.get(key.id) ?? 0);
  }

  /**
   * Favourite one item, or stop: `favorited` is the state asked for, and a
   * request for the state already held writes nothing and answers
   * `changed: false` (wave B hardening). It used to be `toggleFavorite`,
   * which flipped — so a retried request, or one whose answer was lost and
   * was sent again, put the heart back the way it was.
   *
   * Read-then-write is safe here because Dapr runs one turn at a time per
   * actor id and every `item_favorites` row this touches has
   * `user_id = this.key`, so the cached `favorites` this checks cannot go
   * stale between the read and the insert. The database backs that up rather
   * than being relied on: all six item columns carry a
   * `item_favorites_user_id_<type>_id_key` unique constraint
   * (`packages/db/baseline/schema.sql`), so a double insert that somehow got
   * past the turn lock would fail loudly as a unique violation instead of leaving a duplicate row — not be absorbed as an
   * idempotent toggle.
   */
  async setFavorite(
    ctx: Ctx,
    requested: ItemRef,
    favorited: boolean,
  ): Promise<SetFavoriteResult> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "change these favourites");
    if (typeof favorited !== "boolean") {
      throw new ValidationError("favorited must be true or false");
    }
    if (typeof requested?.type !== "string" || !isItemType(requested.type)) {
      throw new ValidationError(`not an item type: ${String(requested?.type)}`);
    }
    // Canonical, because the lookup below is `===` against the cached rows:
    // an uppercase id used to miss an existing favourite, fall through to the
    // insert, and fail on `item_favorites_user_id_<type>_id_key` (23505).
    const ref: ItemRef = {
      type: requested.type,
      id: requireUuid(requested.id, "ref.id"),
    };

    const existing = aggregate.favorites.find((row) => {
      const current = favoriteRef(row);
      return (
        current !== null && current.type === ref.type && current.id === ref.id
      );
    });

    if (!favorited) {
      if (existing === undefined) return { ref, favorited, changed: false };
      await this.tx(async (tx) => {
        await tx.delete(itemFavorites).where(eq(itemFavorites.id, existing.id));
      });
      await this.reload();
      return { ref, favorited, changed: true };
    }
    if (existing !== undefined) return { ref, favorited, changed: false };

    if (!(await this.#itemExists(ref))) {
      throw new NotFoundError(`${ref.type.toLowerCase()} ${ref.id} not found`);
    }
    await this.tx(async (tx) => {
      await tx.insert(itemFavorites).values(favoriteValues(this.key, ref));
    });
    await this.reload();
    return { ref, favorited, changed: true };
  }

  /* ---------------------------------------------------------------------- */
  /* Place interactions                                                      */
  /* ---------------------------------------------------------------------- */

  /** Owner (or admin) only. Where you have been is not friends-visible. */
  async placeInteractions(
    ctx: Ctx,
    page: PageArgs,
  ): Promise<Page<PlaceInteractionDto>> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these place interactions");
    return offsetPage(
      [...aggregate.interactions].sort(byCreatedAtDesc).map(toInteractionDto),
      page,
    );
  }

  /**
   * LISTS-3: the places this user favorited, for `/favorites` and its count.
   * Owner (or admin) only. X27: a favorite whose place has gone back under
   * review is its creator's alone, so it is left out; read fresh, since
   * `places` is not ours to cache.
   */
  async favoritePlaces(
    ctx: Ctx,
    page: PageArgs,
  ): Promise<Page<PlaceInteractionDto>> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these favorite places");
    const loved = aggregate.interactions.filter((row) => row.isFavorite);
    const hidden = await hiddenPlaceIds(
      this.db,
      ctx,
      loved.map((row) => row.placeId),
    );
    return offsetPage(
      loved
        .filter((row) => !hidden.has(row.placeId))
        .sort(byCreatedAtDesc)
        .map(toInteractionDto),
      page,
    );
  }

  /** Owner (or admin) only. `null` when the user has never touched the place. */
  async placeInteraction(
    ctx: Ctx,
    placeId: string,
  ): Promise<PlaceInteractionDto | null> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view this place interaction");
    const id = requireUuid(placeId, "placeId");
    const row = aggregate.interactions.find((r) => r.placeId === id);
    return row === undefined ? null : toInteractionDto(row);
  }

  /**
   * UI parity G16 — this user's rows for a page of places, behind
   * `Place.myInteraction`: the tier-list board's own rating and the map
   * drawer's saved/visited state, for every place on the page in **one**
   * call. Answered from the rows this actor already holds (it writes every
   * one of them, §1.3), so it costs no query — the same reasoning as
   * `favoriteStates`.
   *
   * Owner (or admin) only: where you have been is not friends-visible. The
   * matching subset, in the order asked; a place the user never touched is
   * absent rather than `null`.
   */
  async placeInteractionsFor(
    ctx: Ctx,
    placeIds: readonly string[],
  ): Promise<readonly PlaceInteractionDto[]> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these place interactions");
    if (!Array.isArray(placeIds)) {
      throw new ValidationError(
        "placeInteractionsFor takes a list of place ids",
      );
    }
    requireReverseEdgeBatch(placeIds, "placeInteractionsFor placeIds");
    const byPlace = new Map(
      aggregate.interactions.map((row) => [row.placeId, row]),
    );
    const answer: PlaceInteractionDto[] = [];
    const seen = new Set<string>();
    for (const placeId of placeIds) {
      const id = requireUuid(placeId, "placeId");
      if (seen.has(id)) continue;
      seen.add(id);
      const row = byPlace.get(id);
      if (row !== undefined) answer.push(toInteractionDto(row));
    }
    return answer;
  }

  /**
   * Upsert this user's row for a place.
   *
   * **`visitCount` is computed here and is not an input** (§2.1: "visit count
   * is computed here, never client-supplied"). Today the browser reads the
   * count, adds one and posts it back — two tabs, or one retried mutation, and
   * the count is wrong, and nothing stops a client posting `visit_count: 9999`.
   *
   * The rule: the count increments, and `lastVisitedAt` moves, only on the
   * **transition** from not-visited to visited. That makes the operation
   * idempotent — pressing "visited" twice is one visit, which is also what the
   * old client did by accident and what a user expects.
   */
  async recordPlaceInteraction(
    ctx: Ctx,
    input: RecordPlaceInteractionInput,
  ): Promise<PlaceInteractionDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "record this place interaction");
    const placeId = requireUuid(input?.placeId, "placeId");

    if (input.rating !== undefined && input.rating !== null) {
      if (
        !Number.isInteger(input.rating) ||
        input.rating < 1 ||
        input.rating > 5
      ) {
        throw new ValidationError(
          `rating must be an integer 1–5, got ${String(input.rating)}`,
        );
      }
    }
    if (input.notes != null && input.notes.length > MAX_NOTES) {
      throw new ValidationError(
        `notes must be at most ${MAX_NOTES} characters`,
      );
    }
    const tags =
      input.tags === undefined
        ? undefined
        : input.tags === null
          ? null
          : normaliseTags(input.tags);

    // X27: "exists" means "exists for this viewer" — a place still under
    // review is its creator's alone, and anybody else saving it would learn
    // it exists. Absent and hidden are one answer.
    if (!(await this.#placeVisible(ctx, placeId))) {
      throw new NotFoundError(`place ${placeId} not found`);
    }

    const row = await this.tx(async (tx) => {
      // Read inside the transaction so the computed count is derived from
      // committed state, not from the activation cache.
      const [current] = await tx
        .select()
        .from(userPlaceInteractions)
        .where(
          and(
            eq(userPlaceInteractions.userId, this.key),
            eq(userPlaceInteractions.placeId, placeId),
          ),
        );

      const wasVisited = current?.isVisited ?? false;
      const willBeVisited = input.isVisited ?? wasVisited;
      const visitLogged = willBeVisited && !wasVisited;
      const visitCount = (current?.visitCount ?? 0) + (visitLogged ? 1 : 0);
      const lastVisitedAt = visitLogged
        ? new Date()
        : (current?.lastVisitedAt ?? null);

      const values = {
        userId: this.key,
        placeId,
        isFavorite: input.isFavorite ?? current?.isFavorite ?? false,
        isVisited: willBeVisited,
        // X08/D11: "Want to try" is a list of places you have not been to
        // yet, so the first visit takes a place off it — unless this same
        // call says otherwise. Only on the transition, so re-saving a place
        // you have already visited sticks.
        wantToVisit:
          input.wantToVisit ??
          (visitLogged ? false : (current?.wantToVisit ?? false)),
        rating:
          input.rating === undefined ? (current?.rating ?? null) : input.rating,
        notes:
          input.notes === undefined ? (current?.notes ?? null) : input.notes,
        tags: tags === undefined ? (current?.tags ?? null) : tags,
        visitCount,
        lastVisitedAt,
        updatedAt: new Date(),
      };

      const [written] = await tx
        .insert(userPlaceInteractions)
        .values(values)
        .onConflictDoUpdate({
          target: [userPlaceInteractions.userId, userPlaceInteractions.placeId],
          set: {
            isFavorite: values.isFavorite,
            isVisited: values.isVisited,
            wantToVisit: values.wantToVisit,
            rating: values.rating,
            notes: values.notes,
            tags: values.tags,
            visitCount: values.visitCount,
            lastVisitedAt: values.lastVisitedAt,
            updatedAt: values.updatedAt,
          },
        })
        .returning();
      if (written === undefined) {
        throw new ConflictError(
          `could not record an interaction for place ${placeId}`,
        );
      }
      return written;
    });
    await this.reload();
    return toInteractionDto(row);
  }

  /* ---------------------------------------------------------------------- */
  /* Want to try (X08)                                                       */
  /* ---------------------------------------------------------------------- */

  /**
   * The list, newest first: `want_to_try` rows and the places marked
   * `want_to_visit`. Owner (or admin) only.
   *
   * Read fresh, not from the activation's rows. This key is the only writer
   * of those rows, but not the only thing that removes them: a recipe's
   * author deleting it (`RecipeActor.delete`) cascades every user's wish for
   * it away underneath their activations. A cached row would then be listed
   * as an entry whose recipe no longer resolves — a field error, which fails
   * the whole `/want-to-try` read (`runApiOperation` throws on any error).
   * Two indexed reads of one user's rows; `wantToTryStates` keeps answering
   * from the cache, where a stale key is harmless.
   */
  async wantToTry(
    ctx: Ctx,
    page: PageArgs,
    kinds?: readonly WantToTryKind[] | null,
  ): Promise<Page<WantToTryEntryDto>> {
    this.requireAggregate();
    this.#requireSelf(ctx, "view this want-to-try list");
    if (kinds !== null && kinds !== undefined && !Array.isArray(kinds)) {
      throw new ValidationError("kinds must be a list");
    }
    for (const kind of kinds ?? []) {
      if (!isWantToTryKind(kind)) {
        throw new ValidationError(`not a want-to-try kind: ${String(kind)}`);
      }
    }
    const only = new Set<WantToTryKind>(
      kinds === null || kinds === undefined || kinds.length === 0
        ? ["ITEM", "RECIPE", "PLACE"]
        : kinds,
    );

    const [wishRows, placeRows] = await Promise.all([
      only.has("ITEM") || only.has("RECIPE")
        ? this.db.select().from(wantToTry).where(eq(wantToTry.userId, this.key))
        : Promise.resolve([]),
      only.has("PLACE")
        ? this.db
            .select()
            .from(userPlaceInteractions)
            .where(
              and(
                eq(userPlaceInteractions.userId, this.key),
                eq(userPlaceInteractions.wantToVisit, true),
                // X27/D28: a place under review is its creator's alone. A
                // row saved before review moved it out of reach must drop
                // out silently — the list resolves each place by id, and a
                // hidden one would fail the whole page (or name it).
                placeRefVisibleSql(ctx, sql`${userPlaceInteractions.placeId}`),
              ),
            )
        : Promise.resolve([]),
    ]);

    // X15: a recipe made private (or deleted) since it was saved drops out
    // silently — the list resolves each recipe by id, and a hidden one would
    // fail the whole page or name it.
    const recipesShown = await visibleRecipeIds(
      this.db,
      ctx,
      wishRows.flatMap((row) => (row.recipeId === null ? [] : [row.recipeId])),
    );
    const entries: { entry: WantToTryEntryDto; at: number; id: string }[] = [];
    for (const row of wishRows) {
      const target = wishTarget(row);
      if (target === null || !only.has(target.kind)) continue;
      if (target.kind === "RECIPE" && !recipesShown.has(target.recipeId)) {
        continue;
      }
      entries.push({
        entry: { target, savedAt: requiredIso(row.createdAt) },
        at: row.createdAt?.getTime() ?? 0,
        id: row.id,
      });
    }
    for (const row of placeRows) {
      const at = row.updatedAt ?? row.createdAt;
      entries.push({
        entry: {
          target: { kind: "PLACE", placeId: row.placeId },
          savedAt: requiredIso(at),
        },
        at: at?.getTime() ?? 0,
        id: row.id,
      });
    }
    // Newest first; the row id breaks ties so paging is stable.
    entries.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
    return offsetPage(
      entries.map(({ entry }) => entry),
      page,
    );
  }

  /**
   * Which of `targets` are on the list, as `wantToTryKey`s — the matching
   * subset, from the cached rows (the `favoriteStates` shape and reasoning).
   */
  async wantToTryStates(
    ctx: Ctx,
    targets: readonly WantToTryTarget[],
  ): Promise<readonly string[]> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view this want-to-try list");
    if (!Array.isArray(targets)) {
      throw new ValidationError("wantToTryStates takes a list of targets");
    }
    const saved = this.#savedKeys(aggregate);
    const answer: string[] = [];
    const seen = new Set<string>();
    for (const requested of targets) {
      const key = wantToTryKey(canonicalTarget(requested));
      if (seen.has(key)) continue;
      seen.add(key);
      if (saved.has(key)) answer.push(key);
    }
    return answer;
  }

  /**
   * Put a target on the list (`wantToTry: true`) or take it off. `set`, not
   * `toggle`: asking for the state it is already in changes nothing and says
   * so (`changed: false`), so an Undo, a double tap or a retried request can
   * never flip it the wrong way.
   *
   * Items and recipes are `want_to_try` rows; read-then-write is safe for the
   * reason `setFavorite` gives (one turn at a time, and every row here is
   * this key's), and the per-column unique constraints make a duplicate fail
   * loudly rather than stick. A place goes through `recordPlaceInteraction`,
   * which owns `user_place_interactions`' upsert — one writer of that row.
   */
  async setWantToTry(
    ctx: Ctx,
    requested: WantToTryTarget,
    on: boolean,
  ): Promise<SetWantToTryResult> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "change this want-to-try list");
    if (typeof on !== "boolean") {
      throw new ValidationError("wantToTry must be true or false");
    }
    const target = canonicalTarget(requested);
    const key = wantToTryKey(target);
    const already = this.#savedKeys(aggregate).has(key);
    if (already === on) return { target, wantToTry: on, changed: false };

    if (target.kind === "PLACE") {
      const row = await this.recordPlaceInteraction(ctx, {
        placeId: target.placeId,
        wantToVisit: on,
      });
      return { target, wantToTry: row.wantToVisit, changed: true };
    }

    if (!on) {
      const existing = aggregate.wishes.find((row) => {
        const current = wishTarget(row);
        return current !== null && wantToTryKey(current) === key;
      });
      if (existing !== undefined) {
        await this.tx(async (tx) => {
          await tx.delete(wantToTry).where(eq(wantToTry.id, existing.id));
        });
        this.#removedWishes.set(key, {
          createdAt: existing.createdAt,
          at: Date.now(),
        });
        await this.reload();
      }
      return { target, wantToTry: false, changed: existing !== undefined };
    }

    const restored = this.#takeRemovedWish(key);
    const savedAt = restored === null ? {} : { createdAt: restored };
    if (target.kind === "ITEM") {
      if (!(await this.#itemExists(target.item))) {
        throw new NotFoundError(
          `${target.item.type.toLowerCase()} ${target.item.id} not found`,
        );
      }
      await this.tx(async (tx) => {
        await tx.insert(wantToTry).values({
          userId: this.key,
          ...savedAt,
          ...WISHES.values(target.item),
        });
      });
    } else {
      // X15: a recipe the viewer may not see is "not found", exactly like
      // one that does not exist — saving it must not confirm it exists.
      if (!(await this.#recipeVisible(ctx, target.recipeId))) {
        throw new NotFoundError(`recipe ${target.recipeId} not found`);
      }
      await this.tx(async (tx) => {
        await tx
          .insert(wantToTry)
          .values({ userId: this.key, ...savedAt, recipeId: target.recipeId });
      });
    }
    await this.reload();
    return { target, wantToTry: true, changed: true };
  }

  /**
   * F-71: when `key` was first saved, if this activation took it off within
   * the window — consumed, so it restores once — else `null`.
   */
  #takeRemovedWish(key: string): Date | null {
    const now = Date.now();
    for (const [k, entry] of this.#removedWishes) {
      if (now - entry.at > WISH_RESTORE_WINDOW_MS)
        this.#removedWishes.delete(k);
    }
    const entry = this.#removedWishes.get(key);
    if (entry === undefined) return null;
    this.#removedWishes.delete(key);
    return entry.createdAt;
  }

  /** Every key on the list: `want_to_try` rows plus `want_to_visit` places. */
  #savedKeys(aggregate: UserAggregate): Set<string> {
    const keys = new Set<string>();
    for (const row of aggregate.wishes) {
      const target = wishTarget(row);
      if (target !== null) keys.add(wantToTryKey(target));
    }
    for (const row of aggregate.interactions) {
      if (row.wantToVisit === true) {
        keys.add(wantToTryKey({ kind: "PLACE", placeId: row.placeId }));
      }
    }
    return keys;
  }

  /* ---------------------------------------------------------------------- */
  /* Bar pantry (D23)                                                        */
  /* ---------------------------------------------------------------------- */

  /**
   * The toggles that are on, in pantry-screen order. A stored kind this build
   * no longer lists is dropped from the answer, not the table: renaming a kind
   * is a migration, and until it runs the row is simply not a toggle.
   */
  async barPantry(ctx: Ctx): Promise<readonly BarKind[]> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "read this bar pantry");
    const on = new Set(aggregate.pantry.map((row) => row.kind));
    return PANTRY_KINDS.filter((kind) => on.has(kind));
  }

  /**
   * One toggle. `have: true` inserts (a no-op if the row is there — the
   * primary key is `(user_id, kind)`), `have: false` deletes. Only the
   * ~30 `PANTRY_KINDS`: cellar spirits count automatically (D23) and are not
   * a toggle.
   */
  async setBarPantryItem(
    ctx: Ctx,
    input: SetBarPantryItemInput,
  ): Promise<BarPantryItemDto> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "change this bar pantry");
    if (!isPantryKind(input?.kind)) {
      throw new ValidationError(
        `not a Bar pantry item: ${JSON.stringify(input?.kind)} (one of ` +
          `${PANTRY_KINDS.join(", ")})`,
      );
    }
    if (typeof input.have !== "boolean") {
      throw new ValidationError("`have` must be true or false");
    }
    const kind = input.kind;
    const present = aggregate.pantry.some((row) => row.kind === kind);
    if (present === input.have) return { kind, have: input.have };
    await this.tx(async (tx) => {
      if (input.have) {
        await tx
          .insert(barPantryItems)
          .values({ userId: this.key, kind })
          .onConflictDoNothing();
      } else {
        await tx
          .delete(barPantryItems)
          .where(
            and(
              eq(barPantryItems.userId, this.key),
              eq(barPantryItems.kind, kind),
            ),
          );
      }
    });
    await this.reload();
    return { kind, have: input.have };
  }

  /* ---------------------------------------------------------------------- */
  /* Recipe Love (D9)                                                        */
  /* ---------------------------------------------------------------------- */

  async recipeLoveStates(
    ctx: Ctx,
    recipeIds: readonly string[],
  ): Promise<readonly string[]> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "read these loves");
    if (!Array.isArray(recipeIds)) {
      throw new ValidationError("recipeLoveStates takes a list of recipe ids");
    }
    const loved = new Set(aggregate.recipeLoves.map((row) => row.recipeId));
    return recipeIds.filter(
      (id) => typeof id === "string" && loved.has(id.toLowerCase()),
    );
  }

  /**
   * Love on, or off — the state asked for, so a retry cannot flip it back
   * (`setFavorite`'s reason). Same turn-lock argument as `setFavorite`, and
   * the same database backstop: `recipe_favorites_user_id_recipe_id_key`.
   */
  async setRecipeLove(
    ctx: Ctx,
    requested: string,
    loved: boolean,
  ): Promise<SetRecipeLoveResult> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "love recipes as this user");
    const recipeId = requireUuid(requested, "recipeId");
    if (typeof loved !== "boolean") {
      throw new ValidationError("loved must be true or false");
    }
    const existing = aggregate.recipeLoves.find(
      (row) => row.recipeId === recipeId,
    );
    if (!loved) {
      if (existing === undefined) return { recipeId, loved, changed: false };
      await this.tx(async (tx) => {
        await tx
          .delete(recipeFavorites)
          .where(eq(recipeFavorites.id, existing.id));
      });
      await this.reload();
      return { recipeId, loved, changed: true };
    }
    if (existing !== undefined) return { recipeId, loved, changed: false };
    // X15: Love on a recipe the viewer may not see is "not found", the same
    // answer as an id that names nothing — no existence oracle.
    if (!(await this.#recipeVisible(ctx, recipeId))) {
      throw new NotFoundError(`recipe ${recipeId} not found`);
    }
    await this.tx(async (tx) => {
      // The wall clock, not the column's `now()` default: `now()` is the
      // transaction's start, and "newest Love first" needs the moment of the
      // tap.
      await tx
        .insert(recipeFavorites)
        .values({ userId: this.key, recipeId, createdAt: new Date() });
    });
    await this.reload();
    return { recipeId, loved, changed: true };
  }

  /**
   * Newest Love first. A recipe deleted since is left out: its row went with
   * it (`ON DELETE CASCADE`, written by `RecipeActor`'s delete, not this
   * actor), so the cached aggregate can still hold it — and handing its id
   * to the API would fail the whole list on one dead node. So is one its
   * author has made private since (X15): the Love stays, and comes back if
   * the recipe is shared again, but the list never names a hidden recipe.
   */
  async lovedRecipes(ctx: Ctx, page: PageArgs): Promise<Page<string>> {
    const aggregate = this.requireAggregate();
    this.#requireSelf(ctx, "view these loves");
    const ids = [...aggregate.recipeLoves]
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map((row) => row.recipeId);
    const alive = await visibleRecipeIds(this.db, ctx, ids);
    return offsetPage(
      ids.filter((id) => alive.has(id)),
      page,
    );
  }

  /**
   * X15: the recipes this user wrote, newest change first. Read fresh —
   * `recipes` is `RecipeActor`'s table, and a recipe written or published a
   * moment ago must be listed now. Self only (`UserActorInterface`).
   */
  async myRecipes(
    ctx: Ctx,
    page: PageArgs,
    drafts?: boolean | null,
  ): Promise<Page<string>> {
    this.requireAggregate();
    this.#requireSelf(ctx, "list these recipes");
    if (
      drafts !== null &&
      drafts !== undefined &&
      typeof drafts !== "boolean"
    ) {
      throw new ValidationError("drafts must be a boolean");
    }
    const rows = await this.db
      .select({ id: recipes.id })
      .from(recipes)
      .where(
        drafts === null || drafts === undefined
          ? eq(recipes.createdById, this.key)
          : and(eq(recipes.createdById, this.key), eq(recipes.isDraft, drafts)),
      )
      .orderBy(
        sql`coalesce(${recipes.updatedAt}, ${recipes.createdAt}) desc nulls last`,
        sql`${recipes.id} asc`,
      )
      .limit(MY_RECIPES_CAP);
    return offsetPage(
      rows.map((row) => row.id),
      page,
    );
  }

  /**
   * X18: the Me hub's four counts (`UserCountsDto` says what each one means).
   * One statement of four indexed sub-selects, every one bounded by this
   * user's own rows, read fresh — the activation's cached rows hold none of
   * them except the place interactions, and a log or bottle written by
   * another actor a moment ago must count.
   *
   * Self (or admin/system) only, like every other list of "mine" here. The
   * counts are the owner's whatever the caller is allowed to see: an admin
   * asking gets *their own* numbers, because this actor is keyed by them.
   */
  /* ---------------------------------------------------------------------- */
  /* Brew prefs — ux-c L08                                                    */
  /* ---------------------------------------------------------------------- */

  /**
   * The refusal for every brew-prefs call that may not proceed: somebody
   * else's prefs, an item that does not exist, and a tea or coffee id that
   * names nothing all answer this one `NotFound` (L6) — a stranger's call
   * cannot tell "not yours" from "no such item".
   */
  #brewPrefsAbsent(item: ItemRef): NotFoundError {
    return new NotFoundError(
      `brew prefs for ${String(item?.type).toLowerCase()} ${String(item?.id)} not found`,
    );
  }

  /** The ref, checked: a tea or a coffee that exists, asked by this user. */
  async #requireBrewItem(ctx: Ctx, item: ItemRef): Promise<ItemRef> {
    // The viewer's own prefs only — not even an admin reads someone's.
    if (ctx.viewerId !== this.key) throw this.#brewPrefsAbsent(item);
    const type: unknown = item?.type;
    if (
      typeof type !== "string" ||
      !(BREW_PREF_ITEM_TYPES as readonly string[]).includes(type) ||
      !isItemType(type)
    ) {
      throw new ValidationError("brew prefs are for a tea or a coffee");
    }
    if (!isUuid(item.id)) throw this.#brewPrefsAbsent(item);
    const ref: ItemRef = { type, id: String(item.id).toLowerCase() };
    if (!(await this.#itemExists(ref))) throw this.#brewPrefsAbsent(ref);
    return ref;
  }

  async #brewPrefsRow(ref: ItemRef): Promise<BrewPrefsRow | null> {
    const [row] = await this.db
      .select()
      .from(itemBrewPrefs)
      .where(and(eq(itemBrewPrefs.userId, this.key), BREW_PREFS.where(ref)));
    return row ?? null;
  }

  async brewPrefs(ctx: Ctx, item: ItemRef): Promise<BrewPrefsDto | null> {
    const ref = await this.#requireBrewItem(ctx, item);
    const row = await this.#brewPrefsRow(ref);
    return row === null ? null : toBrewPrefsDto(ref, row);
  }

  async setBrewPrefs(
    ctx: Ctx,
    input: SetBrewPrefsInput,
  ): Promise<BrewPrefsDto | null> {
    const ref = await this.#requireBrewItem(ctx, input?.item);
    const values = {
      waterTempC: brewNumber(input.waterTempC, "waterTempC", {
        min: 1,
        max: 100,
        integer: true,
      }),
      steepSeconds: brewNumber(input.steepSeconds, "steepSeconds", {
        positive: true,
        integer: true,
      }),
      doseGrams: brewNumber(input.doseGrams, "doseGrams", { positive: true }),
      waterMl: brewNumber(input.waterMl, "waterMl", { positive: true }),
    };
    const empty = Object.values(values).every((value) => value === null);
    await this.tx(async (tx) => {
      // All four cleared is "back to typical": no row at all.
      if (empty) {
        await tx
          .delete(itemBrewPrefs)
          .where(
            and(eq(itemBrewPrefs.userId, this.key), BREW_PREFS.where(ref)),
          );
        return;
      }
      const updated = await tx
        .update(itemBrewPrefs)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(itemBrewPrefs.userId, this.key), BREW_PREFS.where(ref)))
        .returning({ id: itemBrewPrefs.id });
      if (updated.length > 0) return;
      await tx
        .insert(itemBrewPrefs)
        .values({ userId: this.key, ...BREW_PREFS.values(ref), ...values });
    });
    const row = await this.#brewPrefsRow(ref);
    return row === null ? null : toBrewPrefsDto(ref, row);
  }

  async counts(ctx: Ctx): Promise<UserCountsDto> {
    this.requireAggregate();
    this.#requireSelf(ctx, "see these counts");
    const me = this.key;
    const { rows } = await this.db.execute<{
      bottles: number | string;
      logs: number | string;
      places: number | string;
      tier_lists: number | string;
      ratings: number | string;
    }>(sql`
      select
        (select count(*)
           from public.cellar_items ci
           join public.cellars c on c.id = ci.cellar_id
          where ci.empty_at is null and ${cellarOwnedBySql(me, "c")}
        ) as bottles,
        (select count(*) from public.check_ins k where k.user_id = ${me}::uuid
        ) as logs,
        (select count(distinct been.place_id)
           from (
             select upi.place_id from public.user_place_interactions upi
              where upi.user_id = ${me}::uuid and upi.is_visited = true
             union
             select k.place_id from public.check_ins k
              where k.user_id = ${me}::uuid and k.place_id is not null
           ) been
          where ${placeRefVisibleSql(ctx, sql`been.place_id`)}
        ) as places,
        (select count(*) from public.tier_lists t
          where t.created_by_id = ${me}::uuid
        ) as tier_lists,
        -- TasteActor's rule for its own viewer (H5-60): an item scored on a
        -- review or a log counts once, whichever wrote it and however often.
        (select count(*) from (
           select ${ARCS.itemReviews.typeExpr("r")} as type,
                  ${ARCS.itemReviews.idExpr("r")} as item_id
             from public.item_reviews r where r.user_id = ${me}::uuid
           union
           select ${ARCS.checkIns.typeExpr("k")}, ${ARCS.checkIns.idExpr("k")}
             from public.check_ins k
            where k.user_id = ${me}::uuid and k.score is not null
         ) rated
         where rated.type is not null and rated.item_id is not null
        ) as ratings
    `);
    const row = rows[0];
    return {
      bottles: Number(row?.bottles ?? 0),
      logs: Number(row?.logs ?? 0),
      places: Number(row?.places ?? 0),
      tierLists: Number(row?.tier_lists ?? 0),
      ratings: Number(row?.ratings ?? 0),
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Policy helpers                                                          */
  /* ---------------------------------------------------------------------- */

  /** Owner, admin or system. `isOwner` already covers the last two (§1.6). */
  #requireSelf(ctx: Ctx, what: string): void {
    if (isOwner(ctx, this.key)) return;
    throw new ForbiddenError(`only ${this.key} may ${what}`);
  }

  /** `friendRows` must be `#friendRows()`' output — both directions, fresh. */
  #requireSelfOrFriend(
    ctx: Ctx,
    friendRows: readonly FriendRow[],
    what: string,
  ): void {
    if (isOwner(ctx, this.key)) return;
    // `isFriend` deliberately does not short-circuit for admin/system (§1.6);
    // `isOwner` above already let both through.
    if (isFriend(ctx, this.key, friendRows)) return;
    throw new ForbiddenError(`only ${this.key} and their friends may ${what}`);
  }

  /* ---------------------------------------------------------------------- */
  /* Small helpers                                                           */
  /* ---------------------------------------------------------------------- */

  /**
   * Either direction counts, deliberately (§1.7, and `packages/policy`'s
   * `isFriend`): between the two halves of an acceptance — or of a removal —
   * exactly one row exists, and a one-directional answer would flicker for the
   * width of the outbox window.
   *
   * Takes the rows rather than reading them, so the caller decides how fresh
   * they are; every caller passes `#friendRows()`.
   */
  #areFriends(
    friendships: readonly Friendship[],
    otherUserId: string,
  ): boolean {
    return friendships.some(
      (row) =>
        (row.userId === this.key && row.friendId === otherUserId) ||
        (row.userId === otherUserId && row.friendId === this.key),
    );
  }

  /** The other end of a `friends` or `friend_requests` row, from here. */
  #otherSide(row: { userId: string; friendId: string }): string {
    return row.userId === this.key ? row.friendId : row.userId;
  }

  async #request(requestId: string): Promise<FriendRequestRow | undefined> {
    const [row] = await this.db
      .select()
      .from(friendRequests)
      .where(eq(friendRequests.id, requestId));
    return row;
  }

  async #userExists(userId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.id, userId));
    return row !== undefined;
  }

  #placeVisible(ctx: Ctx, placeId: string): Promise<boolean> {
    return placeIsVisible(this.db, ctx, placeId);
  }

  async #recipeVisible(ctx: Ctx, recipeId: string): Promise<boolean> {
    return (await visibleRecipeIds(this.db, ctx, [recipeId])).has(recipeId);
  }

  /**
   * Whether the item behind a favourite exists. A read of another aggregate's
   * table, which §1.1 allows — the rule is about writes. It buys a typed
   * `NotFound` instead of a raw foreign-key violation reaching GraphQL.
   */
  async #itemExists(ref: ItemRef): Promise<boolean> {
    const table = ITEM_TABLES[ref.type];
    const [row] = await this.db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.id, ref.id));
    return row !== undefined;
  }

  async #profileFields(userId: string): Promise<ProfileFields> {
    const found = (await this.#profiles.load([userId])).get(userId);
    return found ?? missingProfile(userId);
  }

  async #profileMap(
    userIds: readonly string[],
  ): Promise<Map<string, ProfileFields>> {
    return userIds.length === 0
      ? new Map()
      : await this.#profiles.load(userIds);
  }

  /** `email` is owner/admin only; everybody else sees `null`. */
  #toProfile(ctx: Ctx, fields: ProfileFields): UserProfileDto {
    return {
      id: fields.id,
      displayName: fields.displayName,
      avatarUrl: fields.avatarUrl,
      avatarFileId: fields.avatarFileId,
      locale: fields.locale,
      email: isOwner(ctx, fields.id) ? fields.email : null,
    };
  }

  /* -- batches and Drink tonight (qa2 PR 2) -------------------------------- */

  /** Nobody else's: not an admin's to see either (LB16). */
  #requireMe(ctx: Ctx, what: string): void {
    this.requireAggregate();
    if (ctx.viewerId !== this.key) {
      throw new ForbiddenError(`only ${this.key} may ${what}`);
    }
  }

  /**
   * B11: the newest batch that is running or stopped, or that an undo still
   * has something to do for: an entry it did, or one that stayed and may go
   * back now (`mayGoBackNow`; what a person changed stays for good). An undo's day is counted as `undo` itself counts
   * it, from when the run ended (H-176). `BottleBatchJobActor` writes both tables; its
   * key is the batch, so finding one by person is a read from here.
   *
   * One drink's own Add new never counts, or one snap would hide a move of 69
   * (LB24): its id is its draft's (`draftFinishBatchId`, read back here).
   *
   * LB26: one stopped with some left is not done with because a newer one came,
   * so `stopped` names the newest of those behind the last, less the ones put
   * away on the device that asks (`except`, LB47).
   */
  async lastBatch(ctx: Ctx, args: LastBatchArgs): Promise<string | null> {
    this.#requireMe(ctx, "see these batches");
    const cellarId =
      args.cellarId == null ? null : requireUuid(args.cellarId, "cellarId");
    const asked = args.actions ?? [];
    for (const action of asked) {
      if (!isBatchAction(action)) {
        throw new ValidationError(`not a batch action: ${String(action)}`);
      }
    }
    const actions =
      asked.length > 0
        ? asked
        : BATCH_ACTIONS.filter((action) => action !== "SET_DRAFTS");
    const except =
      args.stopped === true
        ? (args.except ?? []).map((id) => requireUuid(id, "except"))
        : [];
    if (except.length > LAST_BATCH_EXCEPT_MAX) {
      throw new ValidationError(
        `except takes at most ${LAST_BATCH_EXCEPT_MAX} batches`,
      );
    }
    const last =
      args.stopped === true
        ? await this.lastBatch(ctx, { cellarId, actions })
        : null;
    if (args.stopped === true && last === null) return null;
    const { rows } = await this.db.execute<{ id: string }>(sql`
      select j.id from public.jobs j
      where j.kind = 'bottle-batch'
        and j.created_by = ${this.key}::uuid
        and (j.status in ('running', 'cancelled')
             or coalesce(case when j.cursor->'value'->>'phase' = 'UNDO'
                  then (j.cursor->'value'->>'ranAt')::timestamptz
                  else j.finished_at
                end, now()) > now() - make_interval(hours => ${BATCH_UNDO_HOURS}))
        and j.payload->>'action' in (${sql.join(
          actions.map((action) => sql`${action}`),
          sql`, `,
        )})
        and j.id is distinct from ${last}::uuid
        ${
          except.length === 0
            ? sql``
            : sql`and j.id not in (${sql.join(
                except.map((id) => sql`${id}::uuid`),
                sql`, `,
              )})`
        }
        and not coalesce(
          j.payload->>'action' = 'CONFIRM_DRAFTS'
          and j.payload->'only'->1 is null
          and left(j.id::text, 28) = overlay(
                left(lower(j.payload->'only'->>0), 28) placing '8' from 15 for 1)
          and (('x' || right(j.id::text, 8))::bit(32)
               # ('x' || right(j.payload->'only'->>0, 8))::bit(32))::int & 127
              = ${DRAFT_FINISH_INDEX},
          false)
        and exists (
          select 1 from public.batch_entries e
          where e.batch_id = j.id
            and (j.status in ('running', 'cancelled') or e.status = 'DONE'
                 or ${mayGoBackNow("e")})
            and (${last}::uuid is null
                 or j.status in ('running', 'cancelled') and e.status = 'PENDING'
                    -- A draft added some other way since is not left.
                    and (e.kind <> 'DRAFT' or exists (
                      select 1 from public.item_onboardings d
                      where d.id = e.subject_id
                        and d.status not in (${sql.join(
                          CLOSED_ONBOARDING_STATUSES.map((s) => sql`${s}`),
                          sql`, `,
                        )}))))
            and (${cellarId}::uuid is null
                 or e.from_cellar_id = ${cellarId}::uuid
                 or e.to_cellar_id = ${cellarId}::uuid)
        )
      order by j.created_at desc, j.id desc
      limit 1
    `);
    return rows[0]?.id ?? null;
  }

  async skipTonight(ctx: Ctx, input: SkipTonightInput): Promise<number> {
    this.#requireMe(ctx, "put a drink away");
    const item = this.#requireDrink(input?.item);
    if (!(await this.#itemExists(item))) {
      throw new NotFoundError(`${item.type} ${item.id} not found`);
    }
    const now = new Date();
    const until = tonightEndsAt(now, input.timeZone);
    return await this.#writeSkips(now, async (tx) => {
      await tx
        .insert(drinkTonightSkips)
        .values({
          userId: this.key,
          itemType: item.type,
          itemId: item.id,
          until,
        })
        .onConflictDoUpdate({
          target: [
            drinkTonightSkips.userId,
            drinkTonightSkips.itemType,
            drinkTonightSkips.itemId,
          ],
          set: { until },
        });
    });
  }

  async unskipTonight(ctx: Ctx, item: ItemRef): Promise<number> {
    this.#requireMe(ctx, "take a drink back");
    const { type, id } = this.#requireDrink(item);
    return await this.#writeSkips(new Date(), async (tx) => {
      await tx
        .delete(drinkTonightSkips)
        .where(
          and(
            eq(drinkTonightSkips.userId, this.key),
            eq(drinkTonightSkips.itemType, type),
            eq(drinkTonightSkips.itemId, id),
          ),
        );
    });
  }

  async clearTonightSkips(ctx: Ctx): Promise<number> {
    this.#requireMe(ctx, "take these drinks back");
    return await this.#writeSkips(new Date(), async (tx) => {
      await tx
        .delete(drinkTonightSkips)
        .where(eq(drinkTonightSkips.userId, this.key));
    });
  }

  #requireDrink(item: ItemRef): ItemRef {
    const type: unknown = item?.type;
    if (typeof type !== "string" || !isItemType(type)) {
      throw new ValidationError(`not an item type: ${String(type)}`);
    }
    return { type, id: requireUuid(item.id, "item id") };
  }

  /** `write`, less this user's ended skips; answers how many are left (R5). */
  async #writeSkips(
    now: Date,
    write: (tx: DbOrTx) => Promise<void>,
  ): Promise<number> {
    return await this.tx(async (tx) => {
      await write(tx);
      await tx
        .delete(drinkTonightSkips)
        .where(
          and(
            eq(drinkTonightSkips.userId, this.key),
            lte(drinkTonightSkips.until, now),
          ),
        );
      return await tx.$count(
        drinkTonightSkips,
        eq(drinkTonightSkips.userId, this.key),
      );
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Module-level helpers                                                       */
/* -------------------------------------------------------------------------- */

/** 16 random bytes, base64url: the 22 characters `friend_invites` checks. */
const newInviteSecret = (): string => randomBytes(16).toString("base64url");

/**
 * Whether `candidate` is this invite's secret. Constant-time over equal
 * lengths; anything that is not secret-shaped is simply not a match.
 */
const secretMatches = (
  invite: FriendInviteRow | null,
  candidate: unknown,
): boolean => {
  if (invite === null || !isInviteSecret(candidate)) return false;
  const expected = Buffer.from(invite.secret);
  const given = Buffer.from(candidate);
  return expected.length === given.length && timingSafeEqual(expected, given);
};

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id.localeCompare(b.id);

const byCreatedAtDesc = (
  a: { createdAt: Date | null },
  b: { createdAt: Date | null },
): number => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);

const toInteractionDto = (row: PlaceInteractionRow): PlaceInteractionDto => ({
  id: row.id,
  placeId: row.placeId,
  isFavorite: row.isFavorite ?? false,
  isVisited: row.isVisited ?? false,
  wantToVisit: row.wantToVisit ?? false,
  rating: row.rating ?? null,
  notes: row.notes ?? null,
  tags: row.tags ?? [],
  lastVisitedAt: iso(row.lastVisitedAt),
  visitCount: row.visitCount ?? 0,
  createdAt: requiredIso(row.createdAt),
  updatedAt: requiredIso(row.updatedAt),
});

/**
 * A placeholder for a user whose profile row is missing.
 *
 * `loadAggregate` checks existence against the same row the profile comes
 * from, so the case left is a `friends` or
 * `friend_requests` row naming a user deleted out from under it (both foreign
 * keys are `ON DELETE RESTRICT`, so it takes a deliberate cascade or a manual
 * delete). A friend list that threw on the first such id would be unusable;
 * showing the id is honest and recoverable.
 */
const missingProfile = (userId: string): ProfileFields => ({
  id: userId,
  displayName: userId,
  avatarUrl: null,
  avatarFileId: null,
  locale: null,
  email: null,
});

const normaliseUrl = (value: string | null): string | null => {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError(`avatarUrl is not a URL: ${trimmed}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ValidationError("avatarUrl must be http(s)");
  }
  return parsed.toString();
};

const normaliseLocale = (value: string | null): string | null => {
  if (value === null) return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "") return null;
  // `"user".locale` is `text` and would keep whatever it was given, which is
  // exactly why the check is here: the shape of the value is the application's rule, not the
  // column's.
  if (!/^[a-z]{2,3}$/.test(trimmed)) {
    throw new ValidationError(
      `locale must be a 2–3 letter code, got "${value}"`,
    );
  }
  return trimmed;
};

const normaliseTags = (tags: readonly string[]): string[] => {
  const cleaned = [
    ...new Set(tags.map((tag) => tag.trim()).filter((tag) => tag !== "")),
  ];
  if (cleaned.length > MAX_TAGS) {
    throw new ValidationError(`at most ${MAX_TAGS} tags`);
  }
  return cleaned;
};
