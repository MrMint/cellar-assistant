/**
 * What the item page's menu disc holds (Cellars-Pour's menu, CROSS-LOT "Item
 * ⋯ menu"). A plain module so the rules are testable without a sheet:
 *
 * - **Add to a list**, the **add** ("Add another to Home Cellar") and
 *   **Share** for everyone; the add is left out when you have no cellar to
 *   add to.
 * - **Add photo** when you hold a bottle of it (Cellars-Bottles `menu`,
 *   ITM-96: the photo of your bottle is asked for here, not after an add).
 * - **Move to another cellar** for your own bottle on its URL, when you have
 *   another cellar (MC-move, L13).
 * - **Edit details** for the item's creator (D7): `updateItem` refuses anyone
 *   else, so it is left out rather than drawn disabled.
 * - Last, after a rule: **Delete this bottle** for your own bottle (the
 *   URL's, else the next-up one you hold here, H5-46), else
 *   **Remove my rating** for an item you rated and own none of (L7). Never
 *   both: owned bottles keep Delete.
 */
export type ItemMenuAction =
  | "list"
  | "add"
  | "share"
  | "photo"
  | "move"
  | "edit"
  | "delete"
  | "removeRating";

export type ItemMenuEntry = {
  action: ItemMenuAction;
  label: string;
  /** Sits after the rule, last. */
  last?: true;
  destructive?: true;
};

/**
 * The add's words: the cellar it will open on by name — the page's own, or
 * the only one — else the plain verb for several (Cellars-Bottles `menu`:
 * "Add another to Home Cellar").
 */
export function addLabel(
  cellars: readonly { id: string; name: string }[],
  held: number,
  pageCellarId?: string | null,
): string | null {
  const [only, ...rest] = cellars;
  if (only === undefined) return null;
  const named =
    cellars.find((cellar) => cellar.id === pageCellarId) ??
    (rest.length === 0 ? only : undefined);
  if (named !== undefined) {
    return held > 0 ? `Add another to ${named.name}` : `Add to ${named.name}`;
  }
  return held > 0 ? "Add another bottle" : "Add to cellar";
}

export function itemMenu({
  addLabel: add,
  editHref,
  ownedBottle,
  canMove,
  canRemoveRating,
  canAddPhoto = false,
  heldBottle = false,
  noun = "bottle",
}: {
  addLabel: string | null;
  editHref: string | null;
  /** The bottle the URL names is yours. */
  ownedBottle: boolean;
  /**
   * You hold a bottle of it here though the URL names none: Delete then
   * takes the next-up one, as the board's menu does (Cellars-Bottles
   * `delete` selects `nextUp`, H5-46).
   */
  heldBottle?: boolean;
  /** The kind's word for one: "bottle", "bag", "beer" (`blockNoun`). */
  noun?: string;
  /** You have a cellar other than the bottle's. */
  canMove: boolean;
  canRemoveRating: boolean;
  /** You hold a bottle of it: a private photo of yours. */
  canAddPhoto?: boolean;
}): ItemMenuEntry[] {
  const entries: ItemMenuEntry[] = [{ action: "list", label: "Add to a list" }];
  if (add !== null) entries.push({ action: "add", label: add });
  entries.push({ action: "share", label: "Share" });
  if (canAddPhoto) entries.push({ action: "photo", label: "Add photo" });
  if (ownedBottle && canMove) {
    entries.push({ action: "move", label: "Move to another cellar" });
  }
  if (editHref !== null)
    entries.push({ action: "edit", label: "Edit details" });
  if (ownedBottle || heldBottle) {
    entries.push({
      action: "delete",
      label: `Delete this ${noun}`,
      last: true,
      destructive: true,
    });
  } else if (canRemoveRating) {
    entries.push({
      action: "removeRating",
      label: "Remove my rating",
      last: true,
    });
  }
  return entries;
}
