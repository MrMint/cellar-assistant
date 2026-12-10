/**
 * Capture-Place `quick-add` (PLC-78): a sure read that is one catalog item,
 * reopened over the page (a carried photo or a reopened draft; a camera
 * shot lands by itself, RA-2). Plain functions (`quick-add.test.ts`).
 */

export type QuickAddWords = {
  title: string;
  /** The kit meta line: `year · style · maker`. */
  meta: string;
  /** "Add one more" in a cellar (L1-13: never "+1"); "Use this" without. */
  confirmText: string;
};

export const quickAddWords = ({
  cellarName,
  vintage,
  style,
  maker,
}: {
  /** The cellar the bottle goes into; absent, it is only catalogued. */
  cellarName?: string;
  vintage?: string;
  style?: string;
  maker?: string;
}): QuickAddWords => {
  const parts: string[] = [];
  for (const part of [vintage, style, maker]) {
    const word = part?.trim();
    if (word && !parts.includes(word)) parts.push(word);
  }
  return {
    // Asked, not told: the match says what the bottle is, not that this
    // cellar already holds one.
    title:
      cellarName === undefined
        ? "Is it this one?"
        : `In ${cellarName} already?`,
    meta: parts.join(" · "),
    confirmText: cellarName === undefined ? "Use this" : "Add one more",
  };
};
