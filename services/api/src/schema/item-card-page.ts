/**
 * When an `Item` connection can be answered from the item's `ItemActor.card`
 * (perf pass 2026-11-29).
 *
 * A card carries the first `ITEM_CARD_LIST_CAP` images and brands with their
 * true `totalCount`. `Item.images` and `Item.brands` serve a page from it
 * only when the card holds every row the page covers; otherwise they make the
 * list's own call, so the cap changes what a page costs and never its answer.
 */
import type { CappedList, Page, PageArgs } from "@cellar-assistant/contracts";
import { cappedPage, parseOffsetCursor } from "@cellar-assistant/contracts";

/**
 * The page a connection asked for, cut from the card's capped list — or
 * `null` when the card does not hold that whole window. "Holds" means every
 * row the window covers is among the card's nodes, or the card's nodes are
 * the entire list.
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
