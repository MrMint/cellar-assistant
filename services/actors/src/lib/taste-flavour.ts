/**
 * A person's flavour lean per axis (decisions build, part F.5): deterministic
 * arithmetic over their own ratings and the catalogue's flavour profiles. No
 * model call, ever (L12) — the profiles were the model's job.
 *
 * Per item type, only when at least {@link FLAVOUR_LEAN_MIN_ITEMS} of the
 * items they rated have a profile. Per axis of that type:
 *
 * - an item rated **4 or more** pulls toward its level; one rated **2 or
 *   less** pushes away from it; one in between says nothing;
 * - each is weighted by how far its rating sits from the person's own mean
 *   rating (across everything they rated), so a 5 from someone who rates
 *   everything 3 counts for more than a 4 from someone who rates everything 4;
 * - a level is centred to `(level − 2) / 2`, so 0..4 becomes −1..1, and the
 *   lean is `Σ ±w·c / Σ w` — always within −1..1;
 * - an axis no counted item has a level for (every one `null`, or every
 *   weight 0) is left out rather than reported as a neutral 0.
 */
import {
  FLAVOUR_AXES,
  FLAVOUR_LEAN_MIN_ITEMS,
  type FlavourLevel,
  ITEM_TYPES,
  type ItemType,
  type PersonFlavourProfileDto,
} from "@cellar-assistant/contracts";
import type { TasteRating } from "./taste-agreement.ts";

/** One stored profile: axis id → level, `null` where the model was unsure. */
export type FlavourAxesLevels = Readonly<Record<string, FlavourLevel | null>>;

/** Rated 4 or more: the item pulls the lean toward its levels. */
export const LEAN_LIKED_AT = 4;
/** Rated 2 or less: the item pushes the lean away from its levels. */
export const LEAN_DISLIKED_AT = 2;

const profileKey = (type: ItemType, itemId: string): string =>
  `${type}:${itemId}`;

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * The lean, or `null` when no type reaches {@link FLAVOUR_LEAN_MIN_ITEMS}.
 *
 * `profiles` is keyed `TYPE:itemId` and holds only current-lexicon profiles;
 * a rating whose item has none is not counted, toward the gate or the lean.
 */
export const flavourLeanOf = (
  ratings: readonly TasteRating[],
  profiles: ReadonlyMap<string, FlavourAxesLevels>,
): PersonFlavourProfileDto | null => {
  if (ratings.length === 0) return null;
  // One fixed order, so float sums (and so the rounded lean) do not depend on
  // the order the ratings were read in. Code-unit order, not locale order.
  const ordered = [...ratings].sort((a, b) =>
    a.type === b.type
      ? a.itemId < b.itemId
        ? -1
        : a.itemId > b.itemId
          ? 1
          : a.score - b.score
      : a.type < b.type
        ? -1
        : 1,
  );
  const mean =
    ordered.reduce((sum, rating) => sum + rating.score, 0) / ordered.length;

  const byType: PersonFlavourProfileDto["byType"][number][] = [];
  for (const type of ITEM_TYPES) {
    const profiled = ordered.flatMap((rating) => {
      if (rating.type !== type) return [];
      const levels = profiles.get(profileKey(type, rating.itemId));
      return levels === undefined ? [] : [{ score: rating.score, levels }];
    });
    if (profiled.length < FLAVOUR_LEAN_MIN_ITEMS) continue;

    const axes: { axis: string; lean: number }[] = [];
    for (const axis of FLAVOUR_AXES[type]) {
      let pulled = 0;
      let weight = 0;
      for (const { score, levels } of profiled) {
        const sign =
          score >= LEAN_LIKED_AT ? 1 : score <= LEAN_DISLIKED_AT ? -1 : 0;
        const level = levels[axis.id];
        if (sign === 0 || level === null || level === undefined) continue;
        const w = Math.abs(score - mean);
        pulled += sign * w * ((level - 2) / 2);
        weight += w;
      }
      if (weight === 0) continue;
      // Clamp for float noise only; the arithmetic already keeps it in range.
      const lean = Math.max(-1, Math.min(1, pulled / weight));
      axes.push({ axis: axis.id, lean: round3(lean) || 0 });
    }
    byType.push({ type, axes, items: profiled.length });
  }
  return byType.length === 0 ? null : { byType };
};
