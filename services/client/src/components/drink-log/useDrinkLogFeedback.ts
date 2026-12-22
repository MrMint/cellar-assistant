"use client";

import { useCallback } from "react";
import { useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { formatKitScore } from "@/components/app/parts/Stars";
import { openBottle } from "@/components/item/parts/item-writes";
import {
  OpenCellarItemMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import {
  AddItemReviewMutation,
  DeleteItemReviewMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import type { CheckInOffers, LogDrinkSheetProps } from "./LogDrinkSheet";
import { announceDrinkLogChanged } from "./log-events";
import { DeleteDrinkLogMutation } from "./queries";

type Saved = Parameters<NonNullable<LogDrinkSheetProps["onSaved"]>>[0];

/**
 * "Checked in Barolo" / "Checked in Barolo for 3" — the toast after a new
 * check-in (WALK-13: one verb, Check in; the noun is check-ins).
 */
export const loggedMessage = (
  itemName: string,
  drinkerCount: number,
): string =>
  drinkerCount > 1
    ? `Checked in ${itemName} for ${drinkerCount}`
    : `Checked in ${itemName}`;

const NO_OFFERS: CheckInOffers = { rating: null, sealed: null };

/**
 * What happens after the sheet saves: the caller refreshes, and a new log
 * toasts with **Undo** (design §4.6 — a reversible action does not confirm).
 * Undo is `deleteDrinkLog` on the id the sheet minted, which also takes the
 * companions' entries written with it.
 *
 * Beside Undo it offers the one next step that is missing (L11; ratings,
 * check-ins and bottles stay apart, so each is a tap): Open it for a sealed
 * bottle of yours, else Use as my rating for a score on an unrated item.
 */
export function useDrinkLogFeedback({
  itemName,
  onChanged,
}: {
  itemName: string;
  onChanged?: () => void;
}): (saved: Saved) => void {
  const [, deleteDrinkLog] = useMutation(DeleteDrinkLogMutation);
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, deleteReview] = useMutation(DeleteItemReviewMutation);
  const [, openItem] = useMutation(OpenCellarItemMutation);
  const [, updateItem] = useMutation(UpdateCellarItemMutation);

  /** ITEM-10: the score only. A rating is read more widely than a check-in. */
  const rate = useCallback(
    async ({ itemId, type, score }: NonNullable<CheckInOffers["rating"]>) => {
      const reviewId = crypto.randomUUID();
      const added = await addReview({
        itemId,
        type,
        input: { reviewId, score },
      });
      const result = unwrapResult(added.data?.addItemReview, "ItemReview");
      if (!result.ok) {
        notify("Couldn’t save your rating", {
          tone: "error",
          description: result.error.message,
        });
        return;
      }
      onChanged?.();
      notify(`Rated ${formatKitScore(score)} · ${itemName}`, {
        tone: "success",
        undo: () => {
          void (async () => {
            const undone = unwrapResult(
              (await deleteReview({ itemId, type, reviewId })).data
                ?.deleteItemReview,
              "DeletedItemReview",
            );
            if (undone.ok) notify("Rating removed");
            else
              notify("Couldn’t undo that rating", {
                tone: "error",
                description: undone.error.message,
              });
            onChanged?.();
          })();
        },
      });
    },
    [addReview, deleteReview, itemName, onChanged],
  );

  return useCallback(
    (saved: Saved) => {
      onChanged?.();
      // A cocktail logged from a menu has neither a bottle nor an item rating.
      const { rating, sealed } = saved.offers ?? NO_OFFERS;
      const useAsRating =
        rating === null
          ? undefined
          : {
              label: "Use as my rating",
              ariaLabel: `Use as my rating: ${formatKitScore(rating.score)} for ${itemName}`,
              onClick: () => void rate(rating),
            };
      /** ITEM-21: a check-in leaves the bottle sealed, so offer to open it. */
      const openIt = async (bottle: NonNullable<CheckInOffers["sealed"]>) => {
        const opened = await openBottle(
          { open: openItem, update: updateItem },
          { ...bottle, isOwner: true, openAt: null, emptyAt: null },
        );
        if (!opened.ok) {
          notify("Couldn’t open it", {
            tone: "error",
            description: opened.message,
          });
          return;
        }
        onChanged?.();
        notify(`Opened ${itemName}`, {
          // The rating's turn: a toast holds one offer beside Undo.
          secondAction: useAsRating,
          undo: () => {
            void opened.undo().then((undone) => {
              if (!undone.ok)
                notify("Couldn’t undo that", {
                  tone: "error",
                  description: undone.message,
                });
              onChanged?.();
            });
          },
        });
      };
      if (saved.kind === "edit") {
        notify("Check-in updated", {
          tone: "success",
          secondAction: useAsRating,
        });
        return;
      }
      notify(loggedMessage(itemName, saved.drinkerCount), {
        tone: "success",
        secondAction:
          sealed === null
            ? useAsRating
            : {
                label: "Open it",
                ariaLabel: `Open it: ${itemName}`,
                onClick: () => void openIt(sealed),
              },
        undo: () => {
          void (async () => {
            const result = unwrapResult(
              (await deleteDrinkLog({ id: saved.entryId })).data
                ?.deleteDrinkLog,
              "DeletedDrinkLogPayload",
            );
            if (!result.ok) {
              notify("Couldn't undo that check-in", {
                tone: "error",
                description: result.error.message,
              });
              return;
            }
            notify("Check-in removed");
            announceDrinkLogChanged(null);
            onChanged?.();
          })();
        },
      });
    },
    [deleteDrinkLog, itemName, onChanged, openItem, rate, updateItem],
  );
}
