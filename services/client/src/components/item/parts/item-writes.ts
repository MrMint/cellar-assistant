import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { DeleteDrinkLogMutation } from "@/components/drink-log/queries";
import type {
  CheckInMutation,
  EmptyCellarItemMutation,
  OpenCellarItemMutation,
  RemoveItemFromCellarMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import type { ResultOf, VariablesOf } from "@/lib/api/graphql";
import type {
  AddItemReviewMutation,
  DeleteItemReviewMutation,
} from "@/lib/api/items";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { undoFinishInput } from "../finish-bottle";
import type { RestoreCellarItemMutation } from "../fragments";

/**
 * C2's item-page writes as plain functions over urql's executors, so each
 * guard — the wrong write it must never make — is tested without a page
 * (`item-writes.test.ts`). Every guard refuses before any call: a refused
 * write sends nothing.
 */

/** What urql's `useMutation` executor returns, as far as these read it. */
type Exec<TDoc> = (
  variables: VariablesOf<TDoc>,
) => Promise<{ data?: ResultOf<TDoc> | null; error?: unknown }>;

type Failed = { ok: false; message: string };
export type WriteResult = { ok: true } | Failed;
export type UndoableResult =
  { ok: true; undo: () => Promise<WriteResult> } | Failed;

const refused = (message: string): Failed => ({ ok: false, message });

const transport = (error: unknown): Failed =>
  refused(
    failureFromTransport(error as Parameters<typeof failureFromTransport>[0])
      .message,
  );

const newUuid = () => crypto.randomUUID();

// ── Move (MC-move, L13) ─────────────────────────────────────────────────

export type MoveTarget = { id: string; name: string };

/** The cellars a bottle may move to: the ones offered, less its own. */
export const moveTargets = (
  cellars: readonly MoveTarget[],
  fromCellarId: string,
): MoveTarget[] => cellars.filter((cellar) => cellar.id !== fromCellarId);

/**
 * Move a bottle of yours to another of your cellars. It loses its shelf
 * `location` (the API clears it); its rating, note and logs stay. Undo moves
 * it back and then sets the `location` it had (a move clears it whatever the
 * same patch says, so that is a second write).
 */
export async function moveBottle(
  update: Exec<typeof UpdateCellarItemMutation>,
  {
    bottle,
    to,
    targets,
  }: {
    bottle: {
      id: string;
      cellarId: string;
      isOwner: boolean;
      location?: string | null;
    };
    to: string;
    targets: readonly MoveTarget[];
  },
): Promise<UndoableResult> {
  if (!bottle.isOwner) return refused("Only its owner can move this bottle");
  if (to === bottle.cellarId) return refused("It is already there");
  if (!targets.some((target) => target.id === to)) {
    return refused("You can only move it to one of your cellars");
  }
  const send = async (
    from: string,
    input: { cellarId: string } | { location: string },
  ): Promise<WriteResult> => {
    const response = await update({
      cellarId: from,
      cellarItemId: bottle.id,
      input,
    });
    if (response.error) return transport(response.error);
    const result = unwrapResult(response.data?.updateCellarItem, "CellarItem");
    return result.ok ? { ok: true } : refused(result.error.message);
  };
  const moved = await send(bottle.cellarId, { cellarId: to });
  if (!moved.ok) return moved;
  const location = bottle.location ?? null;
  return {
    ok: true,
    undo: async () => {
      const back = await send(to, { cellarId: bottle.cellarId });
      if (!back.ok || location === null) return back;
      const placed = await send(bottle.cellarId, { location });
      return placed.ok
        ? placed
        : refused(`It moved back, but set “${location}” on it again.`);
    },
  };
}

/** The move toast's second line: the shelf spot the move cleared. */
export const movedNote = (
  location: string | null | undefined,
): string | undefined =>
  location == null || location === ""
    ? undefined
    : `“${location}” was cleared.`;

// ── Finish and remove (OWNER-4) ─────────────────────────────────────────

/**
 * Finish your own bottle, open or sealed, in one write and with no check-in.
 * Undo restores the level and, for one that was sealed, that it was.
 */
export async function finishBottle(
  deps: {
    empty: Exec<typeof EmptyCellarItemMutation>;
    update: Exec<typeof UpdateCellarItemMutation>;
  },
  bottle: {
    id: string;
    cellarId: string;
    isOwner: boolean;
    openAt: string | null;
    emptyAt: string | null;
    percentageRemaining: number;
  },
): Promise<UndoableResult> {
  if (!bottle.isOwner) return refused("Only its owner can finish this");
  if (bottle.emptyAt !== null) return refused("It is already finished");
  const at = { cellarId: bottle.cellarId, cellarItemId: bottle.id };
  const response = await deps.empty(at);
  if (response.error) return transport(response.error);
  const result = unwrapResult(response.data?.emptyCellarItem, "CellarItem");
  if (!result.ok) return refused(result.error.message);
  return {
    ok: true,
    undo: async () => {
      const back = await deps.update({
        ...at,
        input: {
          ...undoFinishInput(bottle),
          percentageRemaining: bottle.percentageRemaining,
        },
      });
      if (back.error) return transport(back.error);
      const restored = unwrapResult(back.data?.updateCellarItem, "CellarItem");
      return restored.ok ? { ok: true } : refused(restored.error.message);
    },
  };
}

/**
 * Remove a bottle added by mistake. The whole row is read first (`read`), so
 * Undo can put the same bottle back; when that read fails nothing is removed.
 */
export async function removeBottle(
  deps: {
    read: () => Promise<VariablesOf<typeof RestoreCellarItemMutation> | null>;
    remove: Exec<typeof RemoveItemFromCellarMutation>;
    restore: Exec<typeof RestoreCellarItemMutation>;
  },
  bottle: { id: string; cellarId: string; isOwner: boolean },
): Promise<UndoableResult> {
  if (!bottle.isOwner) return refused("Only its owner can remove this");
  const before = await deps.read();
  if (before === null) return refused("Check your connection and try again.");
  const response = await deps.remove({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
  });
  if (response.error) return transport(response.error);
  const removed = unwrapResult(
    response.data?.removeItemFromCellar,
    "RemovedCellarItem",
  );
  if (!removed.ok) return refused(removed.error.message);
  return {
    ok: true,
    undo: async () => {
      const back = await deps.restore(before);
      if (back.error) return transport(back.error);
      const restored = unwrapResult(back.data?.restoreCellarItem, "CellarItem");
      return restored.ok ? { ok: true } : refused(restored.error.message);
    },
  };
}

// ── Remove my rating (L7) ───────────────────────────────────────────────

export type MyReview = { id: string; score: number; text: string | null };

/** L7: offered for an item you rated and own no bottle of. */
export const canRemoveMyRating = ({
  myReview,
  ownsBottle,
}: {
  myReview: MyReview | null;
  ownsBottle: boolean;
}): boolean => myReview !== null && !ownsBottle;

/**
 * Delete your own review — score and note together, since `score` is NOT
 * NULL — and hand back an Undo that re-creates both as they were.
 */
export async function removeMyRating(
  deps: {
    deleteReview: Exec<typeof DeleteItemReviewMutation>;
    addReview: Exec<typeof AddItemReviewMutation>;
  },
  {
    itemId,
    type,
    myReview,
    ownsBottle,
  }: {
    itemId: string;
    type: ApiItemType;
    myReview: MyReview | null;
    ownsBottle: boolean;
  },
): Promise<UndoableResult> {
  if (myReview === null || !canRemoveMyRating({ myReview, ownsBottle })) {
    return refused("There is no rating of yours to remove here");
  }
  const response = await deps.deleteReview({
    itemId,
    type,
    reviewId: myReview.id,
  });
  if (response.error) return transport(response.error);
  const deleted = unwrapResult(
    response.data?.deleteItemReview,
    "DeletedItemReview",
  );
  if (!deleted.ok) return refused(deleted.error.message);

  const undo = async (): Promise<WriteResult> => {
    const again = await deps.addReview({
      itemId,
      type,
      input: {
        // F-148: the same id, so Undo puts back the review that was removed
        // rather than a new one. The server keeps its `createdAt` too: the
        // item actor remembers a review it deleted, for 15 minutes, and an
        // `addItemReview` with that id by its author restores the stamp.
        reviewId: myReview.id,
        score: myReview.score,
        ...(myReview.text === null ? {} : { text: myReview.text }),
      },
    });
    if (again.error) return transport(again.error);
    const result = unwrapResult(again.data?.addItemReview, "ItemReview");
    return result.ok ? { ok: true } : refused(result.error.message);
  };
  return { ok: true, undo };
}

// ── Check in ────────────────────────────────────────────────────────────

/**
 * One tap on your own open (or sealed) bottle: a `checkIn` with an id minted
 * here, so a retry writes one entry and Undo removes exactly that one.
 */
export async function checkInBottle(
  deps: {
    checkIn: Exec<typeof CheckInMutation>;
    deleteLog: Exec<typeof DeleteDrinkLogMutation>;
    newId?: () => string;
  },
  bottle: {
    id: string;
    cellarId: string;
    isOwner: boolean;
    emptyAt: string | null;
  },
): Promise<UndoableResult> {
  if (!bottle.isOwner) return refused("Only its owner checks in from here");
  if (bottle.emptyAt !== null) return refused("This bottle is finished");
  const checkInId = (deps.newId ?? newUuid)();
  const response = await deps.checkIn({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
    checkInId,
  });
  if (response.error) return transport(response.error);
  const result = unwrapResult(response.data?.checkIn, "CheckIn");
  if (!result.ok) return refused(result.error.message);

  const undo = async (): Promise<WriteResult> => {
    const removed = await deps.deleteLog({ id: checkInId });
    if (removed.error) return transport(removed.error);
    const gone = unwrapResult(
      removed.data?.deleteDrinkLog,
      "DeletedDrinkLogPayload",
    );
    return gone.ok ? { ok: true } : refused(gone.error.message);
  };
  return { ok: true, undo };
}

// ── Open one (RA-14, ITM-27) ────────────────────────────────────────────

/**
 * The sealed row's ghost **Open one**: one tap opens your own sealed bottle
 * (`openCellarItem`, which stamps `openAt` now), and Undo clears that stamp
 * again — a sealed bottle has no other trace of the open. Refused before any
 * call for a bottle that is not yours, already open, or finished.
 */
export async function openBottle(
  deps: {
    open: Exec<typeof OpenCellarItemMutation>;
    update: Exec<typeof UpdateCellarItemMutation>;
  },
  bottle: {
    id: string;
    cellarId: string;
    isOwner: boolean;
    openAt: string | null;
    emptyAt: string | null;
  },
): Promise<UndoableResult> {
  if (!bottle.isOwner) return refused("Only its owner can open this bottle");
  if (bottle.emptyAt !== null) return refused("This bottle is finished");
  if (bottle.openAt !== null) return refused("This bottle is already open");
  const response = await deps.open({
    cellarId: bottle.cellarId,
    cellarItemId: bottle.id,
  });
  if (response.error) return transport(response.error);
  const result = unwrapResult(response.data?.openCellarItem, "CellarItem");
  if (!result.ok) return refused(result.error.message);

  const undo = async (): Promise<WriteResult> => {
    const back = await deps.update({
      cellarId: bottle.cellarId,
      cellarItemId: bottle.id,
      input: { openAt: null },
    });
    if (back.error) return transport(back.error);
    const sealed = unwrapResult(back.data?.updateCellarItem, "CellarItem");
    return sealed.ok ? { ok: true } : refused(sealed.error.message);
  };
  return { ok: true, undo };
}

// ── Save the edit form ──────────────────────────────────────────────────

/** "alcohol_content_percentage" and "alcoholContentPercentage" alike. */
const fieldWord = (key: string): string =>
  key
    .replace(/^attributes\./, "")
    .replace(/[_\s-]/g, "")
    .toLowerCase();

/**
 * F-162 (H-128): `updateItem`'s `confirmedFields`. The guesses in
 * `Item.unconfirmedFields` the person settled in the form ("Looks right", or
 * edited), named as the server named them: it matches them word for word
 * against the label read's guesses, and the form's paths are its own
 * (`attributes.alcoholContentPercentage`). A path that was never a guess is
 * not sent.
 */
export const confirmedFields = (
  unconfirmed: readonly string[],
  settled: ReadonlySet<string>,
): string[] => {
  const words = new Set(Array.from(settled, fieldWord));
  return unconfirmed.filter((field) => words.has(fieldWord(field)));
};
