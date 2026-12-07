/**
 * `DraftsCollectionActor(viewerId)` — SV-B (L6, L30).
 *
 * The viewer's saved "Needs details" drafts: `item_onboardings` rows of
 * theirs at `NEEDS_DETAILS`, listed and counted per cellar (or across all of
 * them), plus `Item.unconfirmedFields` — the guesses on items the viewer
 * created that they never accepted or edited.
 *
 * Drafts are per account and owner-only, like every onboarding (§2.1): a
 * viewer only ever reads their own rows, so naming another person's cellar
 * answers that viewer's drafts aimed at it — none — and says nothing about the
 * cellar. A draft is not a cellar item until its floor is met (L6), so the
 * cellar's count is this count, not a `cellar_items` one.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { Ctx } from "./ctx.ts";
import type { ItemRef } from "./items.ts";
import type { ItemOnboardingDto } from "./onboarding.ts";

export type NeedsDetailsArgs = {
  /** One cellar's drafts; absent or `null` for all the viewer's. */
  readonly cellarId?: string | null;
};

/**
 * MC-tofinish (L17, L25, L26): why a row blocks landing, one reason each,
 * first match wins:
 * - `FAILED_PHOTO`: a `FAILED` onboarding with a front-label photo and no
 *   later row of the viewer's for the same image (L26). A failed row with no
 *   photo is an abandoned capture and never lists.
 * - `UNKNOWN_KIND`: a read happened (`defaults` is a non-empty object) and it
 *   named no kind (`detectedItemType` is null).
 * - `WHICH_ONE`: more than one stored candidate match. No candidate store
 *   exists yet, so this is in the enum and never produced (5B's J-24).
 * - `UNFINISHED`: any other saved draft (`NEEDS_DETAILS`): "Finish later" is
 *   the person's own choice not to land it yet (L25).
 *
 * A missing optional field never adds a row of its own (RA-11): the bottle
 * page's check card asks for it once the draft lands.
 */
export const TO_FINISH_REASONS = [
  "FAILED_PHOTO",
  "UNKNOWN_KIND",
  "WHICH_ONE",
  "UNFINISHED",
] as const;
export type ToFinishReason = (typeof TO_FINISH_REASONS)[number];

/** A To finish row: the viewer's onboarding, and why it blocks landing. */
export type ToFinishRowDto = ItemOnboardingDto & {
  readonly reason: ToFinishReason;
};

/** True when a read left something in `defaults` (a non-empty object). */
const hasRead = (defaults: string | null): boolean => {
  if (defaults === null) return false;
  try {
    const value: unknown = JSON.parse(defaults);
    return (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.keys(value).length > 0
    );
  } catch {
    return false;
  }
};

/**
 * The reason a row is To finish, or `null` when it is not one. `failedListed`
 * says whether a `FAILED` row passes L26's test (a photo, and no later row of
 * the viewer's for the same image), which needs the other rows to answer.
 */
export const toFinishReasonOf = (
  row: Pick<ItemOnboardingDto, "status" | "defaults" | "detectedItemType">,
  failedListed: boolean,
): ToFinishReason | null => {
  if (row.status === "FAILED") return failedListed ? "FAILED_PHOTO" : null;
  if (row.status !== "NEEDS_DETAILS") return null;
  if (hasRead(row.defaults) && row.detectedItemType === null) {
    return "UNKNOWN_KIND";
  }
  return "UNFINISHED";
};

export type DraftsCollectionActorInterface = {
  /**
   * MC-tofinish: the viewer's To finish rows, newest first — every
   * `NEEDS_DETAILS` row, and each `FAILED` row L26 lists — each with its
   * reason. One cellar's (rows aimed at it), or all of them.
   */
  toFinish(
    ctx: Ctx,
    args: NeedsDetailsArgs,
  ): Promise<readonly ToFinishRowDto[]>;
  /** How many rows `toFinish` lists. Never `unconfirmedBottleCount` (L2). */
  toFinishCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number>;
  /** Deprecated alias of `toFinish` (L27): the same rows. */
  needsDetails(
    ctx: Ctx,
    args: NeedsDetailsArgs,
  ): Promise<readonly ItemOnboardingDto[]>;
  /** Deprecated alias of `toFinishCount` (L27): the same count. */
  needsDetailsCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number>;
  /**
   * Aligned to `items`: for each, the fields the label read guessed
   * (`defaults.fieldConfidence`) less the ones the person confirmed, from the
   * onboarding that created it. Empty for an item the viewer did not create,
   * or one made without a read. At most `REVERSE_EDGE_MAX_PARENTS` items.
   */
  unconfirmedFields(
    ctx: Ctx,
    items: readonly ItemRef[],
  ): Promise<readonly (readonly string[])[]>;
  /**
   * F-76: how many of the viewer's bottles — not empty, open or sealed, in
   * any cellar they created or co-own — are of an item they created whose
   * `unconfirmedFields` is not empty. Home's "n to check".
   */
  unconfirmedBottleCount(ctx: Ctx): Promise<number>;
};

export const DraftsCollectionActorDescriptor: ActorDescriptor<DraftsCollectionActorInterface> =
  {
    actorType: "DraftsCollectionActor",
    category: "collection",
    methods: {
      toFinish: {},
      toFinishCount: {},
      needsDetails: {},
      needsDetailsCount: {},
      unconfirmedFields: {},
      unconfirmedBottleCount: {},
    },
  };
