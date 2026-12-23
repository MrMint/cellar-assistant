/** A draft's bottles go in as one batch (Q1), and what is said when not. */
import type { Client } from "urql";
import { addBatch } from "@/components/capture/which-one/add-batch";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { AddBottlesInput } from "@/lib/api/batch";
import {
  addRefused,
  batchBottleIds,
  type DraftAdd,
  lookBeforeAdding,
} from "./draft-bottles";

/**
 * How `fileCandidate` adds: a look at what the draft has in, then the batch.
 * `reads` is `readsSoon(client)`, for the look. `onSend` hears the batch as it
 * is sent.
 */
export const draftAdder =
  (
    client: Client,
    reads: Client,
    onboardingId: string,
    item: { id: string; type: ApiItemType },
  ) =>
  async (
    cellarId: string | null,
    quantity: number,
    onSend?: (input: AddBottlesInput) => void,
  ): Promise<AddedToCellar> => {
    const add = await lookBeforeAdding(reads, onboardingId, {
      itemId: item.id,
    });
    return cellarId === null
      ? { count: 0, cellarItemIds: [] }
      : addDraftBottles(client, { add, cellarId, item, quantity, onSend });
  };

export type AddedToCellar = {
  /** Undo and "Make it 6" name it. None when some went in without one. */
  batchId?: string;
  /** How many this add of the draft put in: never what was asked for. */
  count: number;
  /** Which; empty when they couldn't be read, though they are in. */
  cellarItemIds: readonly string[];
};

/**
 * Adds `quantity` of the drink as the batch `add` names. Those that went in
 * one by one before count toward it. An add that had landed already is
 * answered as it stands: another number is `makeItCount`'s to make, and
 * another cellar is refused. Throws in words (L9) when none went in.
 */
export const addDraftBottles = async (
  client: Client,
  {
    add: { batchId, oneByOne },
    cellarId,
    item,
    quantity,
    displayImageId,
    onSend,
  }: {
    add: Pick<DraftAdd, "batchId" | "oneByOne">;
    cellarId: string;
    item: { id: string; type: ApiItemType };
    quantity: number;
    displayImageId?: string;
    onSend?: ((input: AddBottlesInput) => void) | undefined;
  },
): Promise<AddedToCellar> => {
  const left = quantity - oneByOne.length;
  if (left <= 0) return { count: oneByOne.length, cellarItemIds: oneByOne };
  const input = {
    batchId,
    cellarId,
    item: { id: item.id, type: item.type },
    quantity: left,
    displayImageId: displayImageId ?? null,
  };
  onSend?.(input);
  const result = await addBatch(client, input);
  if (!result.ok) throw addRefused(result.error.code);
  const { cellars, bottlesDone } = result.data;
  if (
    cellars.length > 0 &&
    !cellars.some(({ cellar }) => cellar?.id === cellarId)
  ) {
    throw addRefused("CONFLICT");
  }
  // They are in: that they can't be named is no reason to say otherwise. But
  // an Undo names them, so asked twice.
  const ask = () => batchBottleIds(client, batchId).catch(() => []);
  const first = await ask();
  const ids = first.length > 0 ? first : await ask();
  return {
    ...(oneByOne.length === 0 ? { batchId } : {}),
    count: oneByOne.length + bottlesDone,
    cellarItemIds: [...oneByOne, ...ids],
  };
};
