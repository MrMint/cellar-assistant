import type { Client } from "urql";
import { fromPromise } from "xstate";
import { chunk } from "@/components/capture/import/plan";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { announceSave } from "@/components/pwa/install-prompt";
import { AddItemToCellarFromItemMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { addRefused, draftBottleIds, whyRefused } from "../draft-bottles";
import type { InsertCellarItemInput, InsertCellarItemResult } from "./types";
import { attachDisplayImage } from "./uploadItemImage";

/** Adds in flight together, for a draft that lands as many. */
const AT_ONCE = 6;

/** Files these bottles of the item. Throws in words (L9) when one isn't. */
export const fileBottles = async (
  client: Client,
  {
    cellarId,
    item,
    cellarItemIds,
    displayImageId,
  }: {
    cellarId: string;
    item: { id: string; type: ApiItemType };
    cellarItemIds: readonly string[];
    displayImageId: string | undefined;
  },
): Promise<string[]> => {
  const file = async (cellarItemId: string) => {
    const response = await client
      .mutation(AddItemToCellarFromItemMutation, {
        cellarId,
        input: { cellarItemId, item, displayImageId: displayImageId ?? null },
      })
      .toPromise();
    const added = unwrapResult(response.data?.addItemToCellar, "CellarItem");
    if (!added.ok) throw addRefused(added.error.code);
    return added.data.id;
  };
  const filed: string[] = [];
  for (const ids of chunk(cellarItemIds, AT_ONCE)) {
    filed.push(...(await Promise.all(ids.map(file))));
  }
  return filed;
};

/**
 * The six `82450ad1:src/components/{type}/actors/insertCellarItem.ts`, as
 * one: upload the display photo (if any) as an item image, then file the
 * bottle with it as the display image — `insert_cellar_items_one` →
 * `addItemToCellar`, with the draft's own bottle ids (`draftBottleIds`) so
 * neither a retry nor a second device files two. Who may add to the cellar is the server's call
 * (creator or co-owner); a refusal is thrown in words (L9).
 *
 * H-77: a draft's count files that many, each with its own id. They go
 * through here and not `confirmItemOnboarding`'s `quantity`, because a match
 * is never confirmed, and the confirm files bottles without their photo.
 */
export const insertCellarItem = fromPromise(
  async ({
    input: {
      itemId,
      itemType,
      cellarId,
      draftId,
      quantity,
      isMatch,
      displayImage,
      displayImageFileId,
      urqlClient,
    },
  }: {
    input: InsertCellarItemInput;
  }): Promise<InsertCellarItemResult> => {
    // WN-2: asked on their own, so a page's hung read of the draft can't hold
    // them up.
    const soon = readsSoon(urqlClient);
    let alreadyIn = 0;
    const cellarItemIds = await draftBottleIds(
      soon,
      draftId,
      quantity,
      isMatch,
      itemId,
      (count) => {
        alreadyIn = count;
      },
    );
    const displayImageId = await attachDisplayImage(
      urqlClient,
      itemId,
      itemType,
      displayImage,
      displayImageFileId,
    );
    const filed = await fileBottles(urqlClient, {
      cellarId,
      item: { id: itemId, type: itemType },
      cellarItemIds,
      displayImageId,
    }).catch(async (refused) => {
      throw await whyRefused(soon, draftId, refused, itemId);
    });
    // A bottle filed: the install prompt waits for the first (N15). This is
    // the only save on the wizard's "it's one we know" path, which never
    // reaches `createItem`.
    announceSave();
    return { cellarItemIds: filed, alreadyIn };
  },
);
