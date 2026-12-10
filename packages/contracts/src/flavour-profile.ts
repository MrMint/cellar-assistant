/**
 * Catalogue flavour profiles and a person's lean (decisions build, part F).
 *
 * One profile per catalogue item, on its type's `FLAVOUR_AXES`, computed once
 * by the decider (`flavour_profile_decision`) and stored in
 * `item_flavour_profiles`. `FlavourProfileActor` owns the table: `compute`
 * (privileged, delivered by the outbox) writes it, `profile` reads it.
 *
 * A person's lean per axis is `TasteActor.profile`'s `flavour`, computed from
 * these profiles and their own ratings with no model call (L12).
 */
import type { ActorDescriptor } from "./actors.ts";
import type { Ctx } from "./ctx.ts";
import type { ItemType } from "./items.ts";

export type FlavourLevel = 0 | 1 | 2 | 3 | 4;

export type ItemFlavourProfileDto = {
  /**
   * One entry per axis of the item's type, in `FLAVOUR_AXES` order; `level`
   * is `null` when the model was not sure (top-level p below 0.4, L47).
   */
  readonly axes: readonly {
    readonly axis: string;
    readonly level: FlavourLevel | null;
  }[];
  readonly lexiconVersion: number;
};

export type PersonFlavourProfileDto = {
  /**
   * One entry per type the person has rated, in `ITEM_TYPES` order, so a
   * client can tell a type below the floor from one never rated (H-5).
   */
  readonly byType: readonly {
    readonly type: ItemType;
    /**
     * `lean` runs from −1 (toward the axis's low end) to 1 (toward its high
     * end). Empty below the floor (`items` < `FLAVOUR_LEAN_MIN_ITEMS`), and
     * an axis shows only when at least that many of the profiled items have
     * it non-null (L48's sparse-axis rule).
     */
    readonly axes: readonly { readonly axis: string; readonly lean: number }[];
    /** Rated items of this type that have a current-lexicon profile. */
    readonly items: number;
    /** Rated items of this type, profiled or not. */
    readonly rated: number;
  }[];
};

/** Why `compute` was enqueued: an item's creation, or a manual backfill (L44). */
export type FlavourComputeReason = "create" | "backfill";

export type FlavourComputeOutcome =
  | {
      readonly status: "computed";
      readonly axes: number;
      /** Axes stored `null`: the model was not sure enough. */
      readonly nulls: number;
      readonly model: string;
    }
  | {
      readonly status: "skipped";
      /**
       * `current`: a row at this lexicon version already exists.
       * `gone`: the item no longer exists. `no-lexicon`: its type has no axes.
       */
      readonly reason: "current" | "gone" | "no-lexicon";
    }
  /** No decider is installed (`GOOGLE_AI_API_KEY` unset): nothing written, nothing thrown (L5). */
  | { readonly status: "unconfigured" };

export type FlavourProfileActorInterface = {
  /**
   * The item's stored profile at the current lexicon version, or `null` when
   * it has none (never computed, still queued, or computed under an older
   * lexicon). Signed-in callers; a single read.
   */
  profile(ctx: Ctx): Promise<ItemFlavourProfileDto | null>;
};

export type InternalFlavourProfileActorInterface = {
  /**
   * `system`/`admin` only. Computes this actor's own item's profile — the item
   * is the actor key, so the payload cannot name another — and skips, with no
   * model call, an item whose row is already at the current lexicon version.
   */
  compute(
    ctx: Ctx,
    payload: { readonly reason: FlavourComputeReason },
  ): Promise<FlavourComputeOutcome>;
};

export const FlavourProfileActorDescriptor: ActorDescriptor<
  FlavourProfileActorInterface,
  InternalFlavourProfileActorInterface
> = {
  actorType: "FlavourProfileActor",
  category: "entity",
  methods: {
    profile: {},
  },
  internalMethods: {
    // A model call (`flavour_profile_decision`). No bound of its own: the
    // drainer's delivery floor follows `AI_REQUEST_TIMEOUT_MS`.
    compute: {},
  },
};

/**
 * Keyed by the item, exactly as `ItemActor` is (`itemActorId`): `beer:<uuid>`.
 * Re-exported under its own name so a caller reads which actor it addresses.
 */
export { itemActorId as flavourProfileActorId } from "./items.ts";
