/**
 * What an unfinished draft still needs before it can go in (qa2 PR 2, D2).
 *
 * Its own subpath: the client's draft form and the server's Ready count read
 * the same function, and the package root would pull `node:crypto` into the
 * browser.
 */
import type { BatchCellarDto } from "./batches.ts";
import { notBuilt } from "./errors.ts";
import type { ItemOnboardingDto } from "./onboarding.ts";

/**
 * One per draft, the first that applies in this order, so the counts add up
 * to the drafts. The ones answered draft by draft come before the ones a chip
 * can set on many at once.
 */
export const DRAFT_NEEDS = [
  /** The label read failed; take the photo again (LB15). */
  "PHOTO",
  "SEVERAL_MATCHES",
  "NO_NAME",
  /** A name read off a photo that nobody has confirmed (LB10). */
  "CHECK_NAME",
  /** No kind, or no style where the kind must have one. */
  "NO_KIND",
  "NO_YEAR",
  "NO_CELLAR",
] as const;
export type DraftNeed = (typeof DRAFT_NEEDS)[number];

/** Its first need, or `null` when it is ready. */
export const draftNeedOf = (_draft: ItemOnboardingDto): DraftNeed | null =>
  notBuilt("draftNeedOf");

/** `DraftsCollectionActor.toFinishSummary`: To finish's head and its button. */
export type ToFinishSummaryDto = {
  /** Drafts listed, ready ones too; menu matches are not drafts. */
  readonly total: number;
  readonly readyDrinks: number;
  readonly readyBottles: number;
  /** Ready drafts whose drink the catalog lacks. */
  readonly newDrinks: number;
  /** Where the ready bottles would go, most first. */
  readonly cellars: readonly BatchCellarDto[];
  /** In {@link DRAFT_NEEDS}' order; a need with no drafts is left out. */
  readonly needs: readonly {
    readonly need: DraftNeed;
    readonly count: number;
  }[];
};
