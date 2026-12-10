"use client";

import { createContext, useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "urql";
import { notify } from "@/components/app/notify";
import { formatKitScore } from "@/components/app/parts/Stars";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import {
  AddItemReviewMutation,
  DeleteItemReviewMutation,
  SetFavoriteMutation,
  UpdateItemReviewMutation,
} from "@/lib/api/items";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import type { ListBottle } from "./model";

/** The viewer's own review of one item: what 1 to 5 update, or add. */
export const CellarListMyReviewQuery = graphql(
  `
  query CellarListMyReview($type: ItemType!, $itemId: ID!) {
    item(type: $type, id: $itemId) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          myReview {
            __typename
            id
            score
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** What a key write changed on one item, shown before the server says so. */
type Override = {
  /** A rating's null is "not rated": the Undo of a first rating (H5-147). */
  value: boolean | number | null;
  /** Which write set it: a later write's answer never settles an earlier. */
  token: number;
  /** The write landed: the next page read from the server replaces it. */
  settled: boolean;
};

type Field = "favorite" | "rating";

/**
 * The list's overlay, for a tile's own heart: once the heart's write lands,
 * the tile records it here too, so F on that bottle reads what the heart
 * shows rather than the page's value from before the tap. Null outside a
 * `CellarList` (a tile elsewhere keeps only its own optimistic state).
 */
export const ListOverlayContext = createContext<Pick<
  ListOverlay,
  "set" | "settle" | "drop"
> | null>(null);

export type ListOverlay = {
  /** The page's bottles, with every key write in flight or landed drawn. */
  bottles: readonly ListBottle[];
  /** Draw `value` for the item at once; returns the write's token. */
  set: (itemId: string, field: Field, value: boolean | number | null) => number;
  /** The write landed: keep drawing it until the page reads again. */
  settle: (itemId: string, field: Field, token: number) => void;
  /** The write failed: draw what the page says again. */
  drop: (itemId: string, field: Field, token: number) => void;
};

const overrideKey = (itemId: string, field: Field) => `${itemId}:${field}`;

/**
 * The list's optimistic layer for the desktop keys (polish performance § 3).
 * F and 1 to 5 change the tile in the frame they are pressed; a refusal puts
 * it back. A write that landed is drawn until the server's page arrives (the
 * background refresh), which then replaces it, so nothing flickers back in
 * between. Favourite and rating belong to the item, so every tile of it
 * changes.
 */
export function useListOverlay(given: readonly ListBottle[]): ListOverlay {
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Override>>(
    () => new Map(),
  );
  const [seen, setSeen] = useState(given);
  if (seen !== given) {
    // A new page from the server: what landed is in it now. Writes still in
    // flight stay drawn (React's "adjust state on a prop change", in render).
    setSeen(given);
    const kept = new Map<string, Override>();
    overrides.forEach((override, key) => {
      if (!override.settled) kept.set(key, override);
    });
    if (kept.size !== overrides.size) setOverrides(kept);
  }
  const tokens = useRef(0);

  const set = useCallback(
    (itemId: string, field: Field, value: boolean | number | null) => {
      tokens.current += 1;
      const token = tokens.current;
      setOverrides((current) =>
        new Map(current).set(overrideKey(itemId, field), {
          value,
          token,
          settled: false,
        }),
      );
      return token;
    },
    [],
  );
  const finish = useCallback(
    (itemId: string, field: Field, token: number, keep: boolean) => {
      setOverrides((current) => {
        const key = overrideKey(itemId, field);
        const override = current.get(key);
        if (override === undefined || override.token !== token) return current;
        const next = new Map(current);
        if (keep) next.set(key, { ...override, settled: true });
        else next.delete(key);
        return next;
      });
    },
    [],
  );
  const settle = useCallback(
    (itemId: string, field: Field, token: number) =>
      finish(itemId, field, token, true),
    [finish],
  );
  const drop = useCallback(
    (itemId: string, field: Field, token: number) =>
      finish(itemId, field, token, false),
    [finish],
  );

  const bottles = useMemo(() => {
    if (overrides.size === 0) return given;
    return given.map((bottle) => {
      const favorite = overrides.get(overrideKey(bottle.itemId, "favorite"));
      const rating = overrides.get(overrideKey(bottle.itemId, "rating"));
      if (favorite === undefined && rating === undefined) return bottle;
      return {
        ...bottle,
        ...(typeof favorite?.value === "boolean"
          ? { favorite: favorite.value }
          : {}),
        ...(rating !== undefined && typeof rating.value !== "boolean"
          ? { rating: rating.value }
          : {}),
      };
    });
  }, [given, overrides]);

  return { bottles, set, settle, drop };
}

/**
 * The desktop list's F and 1 to 5 on the selected bottle (F-144, KIT § 3
 * keys): favourite (sets the opposite of what the tile shows, never flips
 * blind) and rate. Each draws its answer at once through the list's
 * `overlay`, then answers with a toast, and puts the tile back if the write
 * is refused; the page re-reads in the background. The selected bottle's own
 * review is read while it is selected, so a rating updates it rather than
 * adding a second; a review this hook added is remembered by id, since
 * graphcache has no updater linking it to the item. A key pressed before that
 * read answers is ignored.
 */
export function useBottleKeyWrites(
  selected: ListBottle | undefined,
  overlay: Pick<ListOverlay, "set" | "settle" | "drop">,
): {
  favourite: (bottle: ListBottle) => void;
  rate: (bottle: ListBottle, score: number) => void;
  /** The selected bottle's own review has been read: `rate` will write. */
  ready: boolean;
} {
  const refresh = useBackgroundRefresh();
  const [mine] = useQuery({
    query: CellarListMyReviewQuery,
    variables: {
      type: selected?.type ?? "WINE",
      itemId: selected?.itemId ?? "",
    },
    pause: selected === undefined,
    requestPolicy: "cache-and-network",
  });
  const [, setFavorite] = useMutation(SetFavoriteMutation);
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, updateReview] = useMutation(UpdateItemReviewMutation);
  const { set, settle, drop } = overlay;
  /**
   * Reviews added here, by item: their id, or the add still in flight (a
   * second key press waits on it and updates, rather than adding twice).
   */
  const added = useRef(new Map<string, Promise<string | null>>());
  /** Reviews an Undo deleted: a stale read of one is no review at all. */
  const gone = useRef(new Set<string>());
  const [, deleteReview] = useMutation(DeleteItemReviewMutation);

  const favourite = useCallback(
    (bottle: ListBottle) => {
      const next = !bottle.favorite;
      feedback("tick");
      const token = set(bottle.itemId, "favorite", next);
      void setFavorite({
        itemId: bottle.itemId,
        type: bottle.type,
        favorited: next,
      }).then((response) => {
        const result =
          response.error !== undefined
            ? {
                ok: false as const,
                error: failureFromTransport(response.error),
              }
            : unwrapResult(response.data?.setFavorite, "SetFavoritePayload");
        if (!result.ok) {
          drop(bottle.itemId, "favorite", token);
          notify("Couldn't update your favorites", {
            tone: "error",
            description: result.error.message,
          });
          return;
        }
        settle(bottle.itemId, "favorite", token);
        notify(
          next ? `Favorited · ${bottle.name}` : `Unfavorited · ${bottle.name}`,
        );
        refresh();
      });
    },
    [setFavorite, set, settle, drop, refresh],
  );

  /**
   * Undo a rating: the score it had back on the same review, or, for a
   * first rating, the review deleted (the tile shows "not rated" again).
   */
  const undoRating = useCallback(
    async (bottle: ListBottle, reviewId: string, before: number | null) => {
      const token = set(bottle.itemId, "rating", before);
      let result: { ok: true } | { ok: false; error: { message: string } };
      if (before === null) {
        result = unwrapResult(
          (
            await deleteReview({
              itemId: bottle.itemId,
              type: bottle.type,
              reviewId,
            })
          ).data?.deleteItemReview,
          "DeletedItemReview",
        );
        if (result.ok) {
          added.current.delete(bottle.itemId);
          gone.current.add(reviewId);
        }
      } else {
        result = unwrapResult(
          (
            await updateReview({
              itemId: bottle.itemId,
              type: bottle.type,
              reviewId,
              input: { score: before },
            })
          ).data?.updateItemReview,
          "ItemReview",
        );
      }
      if (!result.ok) {
        drop(bottle.itemId, "rating", token);
        notify("Couldn't undo that", {
          tone: "error",
          description: result.error.message,
        });
        return;
      }
      settle(bottle.itemId, "rating", token);
      notify("Change undone");
      refresh();
    },
    [set, settle, drop, deleteReview, updateReview, refresh],
  );

  const rate = useCallback(
    (bottle: ListBottle, score: number) => {
      const item = unwrapResult(mine.data?.item, "QueryItemSuccess");
      if (!item.ok || item.data.data.id !== bottle.itemId) return;
      feedback("tick");
      // What the tile drew before this press: the Undo puts it back.
      const before = bottle.rating;
      const token = set(bottle.itemId, "rating", score);
      const readId = item.data.data.myReview?.id ?? null;
      const read = readId !== null && gone.current.has(readId) ? null : readId;
      void (async () => {
        const known = (await added.current.get(bottle.itemId)) ?? read;
        let refusal: string | null = null;
        let reviewId: string | null = known;
        if (known === null) {
          const minted = crypto.randomUUID();
          const adding = addReview({
            itemId: bottle.itemId,
            type: bottle.type,
            input: { reviewId: minted, score },
          }).then((response) => {
            const result = unwrapResult(
              response.data?.addItemReview,
              "ItemReview",
            );
            if (result.ok) return minted;
            refusal = result.error.message;
            return null;
          });
          added.current.set(bottle.itemId, adding);
          reviewId = await adding;
          if (reviewId === null) added.current.delete(bottle.itemId);
        } else {
          const result = unwrapResult(
            (
              await updateReview({
                itemId: bottle.itemId,
                type: bottle.type,
                reviewId: known,
                input: { score },
              })
            ).data?.updateItemReview,
            "ItemReview",
          );
          if (!result.ok) refusal = result.error.message;
        }
        if (refusal !== null) {
          drop(bottle.itemId, "rating", token);
          notify("Couldn't save your rating", {
            tone: "error",
            description: refusal,
          });
          return;
        }
        settle(bottle.itemId, "rating", token);
        const written = reviewId;
        notify(`Rated ${formatKitScore(score)} · ${bottle.name}`, {
          tone: "success",
          // H5-147: the tile's rating takes back like every other write.
          undo:
            written === null
              ? undefined
              : () => void undoRating(bottle, written, before),
        });
        refresh();
      })();
    },
    [
      mine.data,
      set,
      settle,
      drop,
      addReview,
      updateReview,
      refresh,
      undoRating,
    ],
  );

  const read = unwrapResult(mine.data?.item, "QueryItemSuccess");
  const ready =
    selected !== undefined && read.ok && read.data.data.id === selected.itemId;
  return { favourite, rate, ready };
}
