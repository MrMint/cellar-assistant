/**
 * Drink tonight (qa2 PR 2): bottles of yours worth opening tonight, and why.
 * `CellarsCollectionActor.drinkTonight` finds them; what a person put away for
 * the day is `UserActor`'s (`drink_tonight_skips`).
 */
import type { CellarItemDto } from "./cellars.ts";
import type { ItemRef } from "./items.ts";
import type { WindowSource } from "./shelf-life.ts";

/** Also the order the groups come in. */
export const DRINK_TONIGHT_REASONS = ["OPEN", "CLOSING", "RATED"] as const;
export type DrinkTonightReason = (typeof DRINK_TONIGHT_REASONS)[number];

/** The most picks **of each reason**; also the default (R2). */
export const DRINK_TONIGHT_MAX = 20;

/** A skip lasts until this hour of the person's morning. */
export const DRINK_TONIGHT_SKIP_UNTIL_HOUR = 5;

export type DrinkTonightArgs = {
  /** IANA zone; whose tonight it is. */
  readonly timeZone: string;
  /** Absent or null: every cellar the viewer created or co-owns. */
  readonly cellarId?: string | null;
  readonly first?: number | null;
};

/** One drink, by one bottle of it. */
export type DrinkTonightPickDto = {
  readonly bottle: CellarItemDto;
  readonly cellarId: string;
  /** Bottles of it in that cellar, this one counted. */
  readonly sameHere: number;
  readonly reason: DrinkTonightReason;
  /** `OPEN`: days since it was opened, and how long its kind keeps. */
  readonly openDays: number | null;
  readonly openLifeFromDays: number | null;
  readonly openLifeUntilDays: number | null;
  /** `CLOSING`: the last day to drink it, `yyyy-mm-dd`, and who says so. */
  readonly until: string | null;
  readonly untilSource: WindowSource | null;
  /** What a `typical` date is typical for: "Rosé". */
  readonly typicalFor: string | null;
  /** The viewer's own rating. */
  readonly rating: number | null;
  /** The day they got it, `yyyy-mm-dd`. */
  readonly gotOn: string | null;
};

export type DrinkTonightDto = {
  readonly picks: readonly DrinkTonightPickDto[];
  /** Drinks put away for the day, in every cellar. */
  readonly skipped: number;
};

export type SkipTonightInput = {
  readonly item: ItemRef;
  readonly timeZone: string;
};
