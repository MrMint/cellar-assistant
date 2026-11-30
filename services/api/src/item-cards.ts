/**
 * The per-request `ItemActor.card` loader (perf pass 2026-11-29).
 *
 * A list card selects an item's core fields, `score`, `myReview`,
 * `images(first: 1)` and `brands(first: 3)`. Each used to be its own
 * `ItemActor` call, so a 20-card page cost ~100 sidecar hops. Every one of
 * those resolvers now asks this cache, which makes **one** `card` call per
 * item per request and hands each field its part.
 *
 * Two rules keep the schema's answers identical:
 *
 * - **A list is served from the card only when the card holds the whole
 *   window asked for** ({@link pageFromCard}). Past `ITEM_CARD_LIST_CAP` the
 *   resolver makes the method's own call, so `images(first: 20)` on an item
 *   page answers exactly as before.
 * - **A write to an item forgets its card** ({@link forgettingItemWrites}). A
 *   mutation document runs its fields in series in one request; without this,
 *   `addReview` followed by a selection of `myReview` would read the card the
 *   first field cached. Any `ItemActor` method that is not a known read counts
 *   as a write, so a method added later errs towards a fresh read.
 */
import type {
  ActorClient,
  ActorInvoker,
  CappedList,
  Ctx,
  ItemCardDto,
  Page,
  PageArgs,
} from "@cellar-assistant/contracts";
import {
  cappedPage,
  ItemActorDescriptor,
  makeActorClient,
  parseOffsetCursor,
} from "@cellar-assistant/contracts";

export type ItemCardCache = {
  /** The card for an `ItemActor` id, fetched at most once per request. */
  readonly get: (actorId: string) => Promise<ItemCardDto>;
  /** Drop one item's card, so the next read goes back to the actor. */
  readonly forget: (actorId: string) => void;
};

export const makeItemCardCache = (actor: () => ActorClient): ItemCardCache => {
  const cards = new Map<string, Promise<ItemCardDto>>();
  // Keyed case-folded: a mutation may name an item with an uppercase uuid
  // (`canonicalActorId` lowercases it on the way to the sidecar), and its
  // write must still forget the card a resolver cached under the lowercase
  // id. Item keys are a lowercase type and a uuid, so folding loses nothing.
  const keyOf = (actorId: string): string => actorId.toLowerCase();
  return {
    get: (actorId) => {
      const key = keyOf(actorId);
      const cached = cards.get(key);
      if (cached !== undefined) return cached;
      const card = actor()(ItemActorDescriptor, actorId).card();
      // A failure is not cached: the next field asks again, as it did when it
      // made its own call.
      card.catch(() => {
        if (cards.get(key) === card) cards.delete(key);
      });
      cards.set(key, card);
      return card;
    },
    forget: (actorId) => {
      cards.delete(keyOf(actorId));
    },
  };
};

/** `ItemActor` methods that change nothing. Everything else forgets the card. */
const ITEM_READS: ReadonlySet<string> = new Set([
  "get",
  "card",
  "getShared",
  "images",
  "image",
  "reviews",
  "score",
  "friendsScore",
  "friendsReviews",
  "myReview",
  "reviewBy",
  "brands",
  "correctionSource",
  "getGeneric",
  "seenAt",
]);

export const forgettingItemWrites =
  (invoke: ActorInvoker, forget: (actorId: string) => void): ActorInvoker =>
  (descriptor, actorId, method, ...args) => {
    if (
      descriptor.actorType === ItemActorDescriptor.actorType &&
      !ITEM_READS.has(method)
    ) {
      forget(actorId);
    }
    return invoke(descriptor, actorId, method, ...args);
  };

/**
 * The page a connection asked for, cut from the card's capped list — or
 * `null` when the card does not hold that whole window and the caller must
 * make the method's own call. "Holds" means every row the window covers is
 * among the card's nodes, or the card's nodes are the entire list.
 */
export const pageFromCard = <T>(
  list: CappedList<T>,
  args: PageArgs,
): Page<T> | null => {
  const start = args.after === null ? 0 : parseOffsetCursor(args.after) + 1;
  const complete = list.nodes.length >= list.totalCount;
  if (!complete && start + args.first > list.nodes.length) return null;
  return cappedPage(list, args);
};

/**
 * The request-scoped actor client and the item-card cache that sits over it.
 * The two are built together because each needs the other: the cache reads
 * through the client, and the client's `ItemActor` writes forget the cache.
 */
export const actorClientWithItemCards = (
  invoke: ActorInvoker,
  ctx: Ctx,
): { actor: ActorClient; itemCards: ItemCardCache } => {
  let actor: ActorClient | undefined;
  const itemCards = makeItemCardCache(() => {
    if (actor === undefined) throw new Error("actor client not built");
    return actor;
  });
  // `makeActorClient` asserts the ctx is not `system` (§1.6).
  actor = makeActorClient(
    forgettingItemWrites(invoke, (actorId) => itemCards.forget(actorId)),
    ctx,
  );
  return { actor, itemCards };
};
