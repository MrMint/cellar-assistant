/**
 * The flavour lexicon: the axes a flavour profile scores and the tags a
 * tasting note can carry, per item type (decisions build, part C).
 *
 * Stub landed by the lead so `platform` and `probes` can start in parallel;
 * `probes` fills it and the lead rules the final wording (L36), since the
 * P11 coherence probe measures exactly these texts. An empty axis list means
 * "no lexicon yet", never "this type has no flavour".
 */
import type { ItemType } from "./items.ts";

export type FlavourAxis = {
  /** Stable id, `[a-z][a-z0-9_]*`; stored in `item_flavour_profiles.axes`. */
  readonly id: string;
  /** Plain words a casual drinker uses, sentence case. */
  readonly label: string;
  /** What the lowest level means, in a few words. */
  readonly low: string;
  /** What the highest level means, in a few words. */
  readonly high: string;
  /** The five level texts the `score` question sends, lowest first (L36). */
  readonly levels: readonly [string, string, string, string, string];
};

export type FlavourTag = {
  readonly id: string;
  readonly label: string;
  /** The item types this tag applies to; never empty. */
  readonly types: readonly ItemType[];
};

/** Bumped on any axis or level wording change; a manual backfill recomputes (L44). */
export const FLAVOUR_LEXICON_VERSION = 0;

export const FLAVOUR_AXES: Readonly<Record<ItemType, readonly FlavourAxis[]>> =
  {
    BEER: [],
    WINE: [],
    SPIRIT: [],
    COFFEE: [],
    SAKE: [],
    TEA: [],
  };

export const FLAVOUR_TAGS: readonly FlavourTag[] = [];
