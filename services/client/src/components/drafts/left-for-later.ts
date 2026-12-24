/** The draft whose form was last left by Finish later, until To finish asks. */
let left: string | null = null;

/**
 * R-625: "Finish later" on a draft's form, on its way back to To finish. That
 * page was kept as it was left, with this draft in its pane, so it is told to
 * go on to the next one.
 */
export const leaveForLater = (draftId: string): void => {
  left = draftId;
};

/** The draft just left for later, once. */
export const takeLeftForLater = (): string | null => {
  const id = left;
  left = null;
  return id;
};
