import { fromPromise } from "xstate";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import { announceSave } from "@/components/pwa/install-prompt";
import { addDraftBottles } from "../draft-batch";
import { lookBeforeAdding, whyRefused } from "../draft-bottles";
import type { InsertCellarItemInput, InsertCellarItemResult } from "./types";
import { attachDisplayImage } from "./uploadItemImage";

/**
 * The six `82450ad1:src/components/{type}/actors/insertCellarItem.ts`, as
 * one: upload the display photo (if any) as an item image, then file the
 * bottles with it as the display image, all in one batch whose id is the
 * draft's own (`lookBeforeAdding`), so neither a retry nor a second device
 * adds twice. Who may add to the cellar is the server's call (creator or
 * co-owner); a refusal is thrown in words (L9).
 *
 * H-77: a draft's count adds that many. They go through here and not
 * `confirmItemOnboarding`'s `quantity`, because a match is never confirmed,
 * and the confirm files bottles without their photo.
 */
export const insertCellarItem = fromPromise(
  ({
    input,
  }: {
    input: InsertCellarItemInput;
  }): Promise<InsertCellarItemResult> => {
    const adding = insert(input);
    input.onAdding?.(adding);
    return adding;
  },
);

const insert = async ({
  itemId,
  itemType,
  cellarId,
  draftId,
  quantity,
  isMatch,
  displayImage,
  displayImageFileId,
  urqlClient,
}: InsertCellarItemInput): Promise<InsertCellarItemResult> => {
  // WN-2: asked on their own, so a page's hung read of the draft can't hold
  // them up.
  const soon = readsSoon(urqlClient);
  const add = await lookBeforeAdding(soon, draftId, { isMatch, itemId });
  const displayImageId = await attachDisplayImage(
    urqlClient,
    itemId,
    itemType,
    displayImage,
    displayImageFileId,
  );
  const added = await addDraftBottles(urqlClient, {
    add,
    cellarId,
    item: { id: itemId, type: itemType },
    quantity,
    displayImageId,
  }).catch(async (refused) => {
    throw await whyRefused(soon, draftId, refused, itemId);
  });
  // A bottle filed: the install prompt waits for the first (N15). This is
  // the only save on the wizard's "it's one we know" path, which never
  // reaches `createItem`.
  announceSave();
  return { ...added, alreadyIn: add.alreadyIn };
};
