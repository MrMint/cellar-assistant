"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { RatingInput } from "@/components/app/RatingInput";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { focusStars } from "@/components/item/parts/ItemPageKeys";
import { removeMyRating } from "@/components/item/parts/item-writes";
import { useRefreshAfterWrite } from "@/components/item/parts/pane-refresh";
import { Button } from "@/components/ui/button";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import {
  AddItemReviewMutation,
  DeleteItemReviewMutation,
  ItemReviewFragment,
  UpdateItemReviewMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { gesture } from "@/lib/motion";
import { RichTextEditor } from "../common/RichTextEditor";
import {
  plainTextFromRichText,
  richTextFromReviewText,
} from "../common/rich-text";
import { LoadingButton } from "../item/LoadingButton";

export type AddReviewProps = {
  itemId: string;
  type: ApiItemType;
  /** The item's name, said by the stars' button (VD-8). */
  name?: string;
  /**
   * `Item.myReview` (G7): the viewer's own review, which this form edits
   * rather than adding a second — the API allows one per viewer.
   */
  myReview?: {
    id: string;
    score: number;
    /** Serialized Lexical state, or null (`richTextFromReviewText`). */
    text: string | null;
  } | null;
};

/**
 * `82450ad1:src/components/review/AddReview.tsx`, restored.
 *
 * Six `{type}Id` props → one `itemId` + `type`; `addReviewAction` →
 * `addItemReview`. Three changes, each forced by the data and each listed in
 * the inventory (§7):
 *
 * - **A score is required.** `item_reviews.score` is NOT NULL (0.5–5 in half
 *   steps, which is exactly what the half-star `Rating` produces), and the old
 *   form let a text-only review through to fail. "Add" waits for a star.
 * - **One review per viewer.** A second `addItemReview` is a `ConflictError`,
 *   so a viewer who already reviewed opens their review pre-filled and saves
 *   with `updateItemReview`; "Delete" (`deleteItemReview`) is there too. The
 *   rewrite had both; the old form allowed unlimited reviews.
 * - The text is stored as the editor's serialized state, as before
 *   (`JSON.stringify(editorState)`), so old and new rows read the same way.
 */
type Review = NonNullable<AddReviewProps["myReview"]>;

/** The editor is never in the server's page, so nothing is typed early. */
const NO_FORM = { current: null };

/**
 * What isn't saved yet: stars, a note, or both (LB50). `over` is the rating
 * the stars were given over, null for none.
 */
type NoteDraft = { score?: number; over?: number | null; text?: string };

/** Kept stars, dropped once the drink's rating has changed since (LB54). */
const keptStars = (
  draft: NoteDraft | null,
  review: Review | null,
): number | undefined =>
  (draft?.over ?? null) === (review?.score ?? null) ? draft?.score : undefined;

const wordsOf = (text: string | null | undefined): string =>
  text == null ? "" : plainTextFromRichText(text).trim();

const noteDraftOf = (kept: unknown): NoteDraft | null => {
  const { score, over, text } = (kept ?? {}) as Partial<
    Record<keyof NoteDraft, unknown>
  >;
  if (typeof text !== "string" && typeof score !== "number") return null;
  return {
    ...(typeof text === "string" ? { text } : {}),
    ...(typeof score === "number"
      ? { score, over: typeof over === "number" ? over : null }
      : {}),
  };
};

/** Keyed: in the desktop pane another item's page takes this one's place. */
export const AddReview = (props: AddReviewProps) => (
  <ReviewEditor key={`${props.type}:${props.itemId}`} {...props} />
);

const ReviewEditor = ({
  itemId,
  type,
  name,
  myReview: given = null,
}: AddReviewProps) => {
  const refreshAfterWrite = useRefreshAfterWrite();
  // Polish § 4: what the last write saved, shown at once while the page
  // re-reads in the background. It answers only for the `myReview` it was
  // saved over; the refreshed page brings a new one, which takes over.
  const [saved, setSaved] = useState<{
    over: Review | null;
    review: Review | null;
  } | null>(null);
  const myReview =
    saved !== null && saved.over === given ? saved.review : given;
  // The `myReview` the page holds now, for an Undo that lands after the
  // refresh has replaced the one the remove was made over (F-43).
  const latestGiven = useRef(given);
  latestGiven.current = given;
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  // F-82: the editor opens only from a press or R, and focus follows it to
  // the stars (the opener it replaced is gone, so focus would fall to
  // <body>). Set by `openEditor`, never at mount.
  const focusOnOpen = useRef(false);
  const stars = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    if (stars.current !== null) focusStars(stars.current);
  }, [open]);
  // VD-7: closing takes the focused Save or Cancel away, so focus goes to
  // the rating that took the editor's place.
  const rating = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) {
      rating.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open]);
  // F-146 / F-147: the editor's draft. It is seeded from the saved review
  // each time the editor opens (`openEditor`), never once at mount, so it
  // follows every refresh (an Add, a Remove from ⋯ and its Undo) and an
  // abandoned edit (Cancel) is thrown away rather than carried to the next.
  const [score, setScore] = useState<number | undefined>(undefined);
  const [text, setText] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // R-279 (L7): a note left by Back is there when the editor opens again.
  const [held, setHeld] = useState<NoteDraft | null>(null);
  const [restores, setRestores] = useState(0);
  const note = wordsOf(myReview?.text);
  // R-318: what the editor opened on. A review changed elsewhere meanwhile is
  // not what was typed here: it is neither kept as a draft nor sent.
  const [openedOn, setOpenedOn] = useState<Review | null>(null);
  const written = open && wordsOf(text) !== wordsOf(openedOn?.text);
  const pickedScore = score === openedOn?.score ? undefined : score;
  const changed =
    written || pickedScore !== undefined
      ? {
          ...(pickedScore === undefined
            ? {}
            : { score: pickedScore, over: openedOn?.score ?? null }),
          ...(written ? { text } : {}),
        }
      : null;
  const { forget } = useKeptDraft(
    `rating-note:${itemId}`,
    open ? changed : held,
    (kept, typed) => {
      if (kept === null) {
        setHeld(null);
        setOpen(false);
        return true;
      }
      const draft = noteDraftOf(kept);
      // Words written before the session answered stand.
      if (draft === null || typed !== null) return false;
      setHeld(draft);
      if (open) {
        setScore((now) => now ?? keptStars(draft, openedOn));
        setText((now) => draft.text ?? now);
        setRestores((count) => count + 1);
      }
      return true;
    },
    NO_FORM,
  );
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, updateReview] = useMutation(UpdateItemReviewMutation);
  const [, deleteReview] = useMutation(DeleteItemReviewMutation);

  const editing = myReview !== null;

  const handleRatingClick = (rating: number) => {
    setScore(rating);
  };

  const canSubmit = score !== undefined && score > 0;

  const finish = (review: Review | null) => {
    setSaved({ over: given, review });
    forget();
    setHeld(null);
    setOpen(false);
    refreshAfterWrite();
  };

  const handleClick = () => {
    if (!canSubmit) return;
    // RESILIENCE-19: closing the editor moves the rows below up. It stays
    // until a quick second tap has passed, so that tap lands on a busy Save
    // and not on whatever slid under the finger.
    const pressedAt = performance.now();
    const secondTapPassed = () =>
      new Promise<void>((resolve) => {
        const left = gesture.holdMs - (performance.now() - pressedAt);
        setTimeout(resolve, Math.max(0, left));
      });
    startTransition(async () => {
      setError(null);
      if (myReview === null) {
        const result = unwrapResult(
          (
            await addReview({
              itemId,
              type,
              input: { reviewId: crypto.randomUUID(), score, text },
            })
          ).data?.addItemReview,
          "ItemReview",
        );
        if (!result.ok) {
          setError(result.error.message);
          return;
        }
        await secondTapPassed();
        finish(reviewOf(result.data));
      } else {
        const result = unwrapResult(
          (
            await updateReview({
              itemId,
              type,
              reviewId: myReview.id,
              input: {
                score:
                  pickedScore ??
                  (myReview.score === openedOn?.score ? score : undefined),
                // The editor rewrites a note's markup when it is only focused.
                text:
                  written || myReview.text === openedOn?.text
                    ? text
                    : undefined,
              },
            })
          ).data?.updateItemReview,
          "ItemReview",
        );
        if (!result.ok) {
          setError(result.error.message);
          return;
        }
        await secondTapPassed();
        finish(reviewOf(result.data));
      }
    });
  };

  // F-43 (FR-5): Remove rating is reversible, so it gets an Undo toast
  // rather than a confirm. Undo writes the same review back (same id, score
  // and note: `removeMyRating`), the way ⋯'s Remove rating does.
  const handleDelete = () => {
    if (myReview === null) return;
    const removed = myReview;
    startTransition(async () => {
      setError(null);
      const result = await removeMyRating(
        { deleteReview, addReview },
        // The editor offers Remove rating whether or not a bottle is owned;
        // that rule is only for ⋯'s offer.
        { itemId, type, myReview: removed, ownsBottle: false },
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      finish(null);
      notify("Rating removed", {
        undo: () => {
          void result.undo().then((undone) => {
            if (!undone.ok) {
              notify("Couldn’t bring your rating back", {
                tone: "error",
                description: undone.message,
              });
              return;
            }
            setSaved({ over: latestGiven.current, review: removed });
            refreshAfterWrite();
          });
        },
      });
    });
  };

  // ITEM-23: `picked` is the star tapped on an unrated item. A rated one
  // opens on its saved score, so a stray tap changes nothing.
  const openEditor = (picked?: number) => {
    feedback("tick");
    setScore(
      (myReview === null ? picked : null) ??
        keptStars(held, myReview) ??
        myReview?.score,
    );
    setText(held?.text ?? myReview?.text ?? undefined);
    setOpenedOn(myReview);
    setHeld(null);
    setError(null);
    focusOnOpen.current = true;
    setOpen(true);
  };
  // Button already sounds the press (KIT § 2); Cancel closes and throws the
  // draft away: the next open is seeded again.
  const cancel = () => {
    forget();
    setHeld(null);
    setOpen(false);
  };

  if (open === false) {
    // Cellars-Bottles 01: the rating and note sit under the photo — the
    // stars (gold: the owner's own verdict), the score beside them, the note,
    // then "Add note" / "Edit note". Tapping the stars opens the editor.
    return (
      <section
        id="your-review"
        data-testid="your-rating"
        aria-label="Your rating"
        className="flex flex-col gap-1"
      >
        <div className="flex items-center gap-4">
          <button
            ref={rating}
            type="button"
            data-item-key="r"
            onClick={(event) => openEditor(tappedStar(event.target))}
            aria-label={ratingName(name, editing ? myReview.score : null)}
            className="-mx-1 inline-flex min-h-11 items-center rounded-md px-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
          >
            <Stars value={myReview?.score ?? null} size="lg" />
          </button>
          {editing && (
            <span className="t-score tabular text-ink">
              {formatKitScore(myReview.score)}
            </span>
          )}
        </div>
        {/* ITM-52 (Cellars-Pour page): the note is a quote under the
            stars, and the quote itself opens the editor; "Add a note" is
            drawn only while there is none. */}
        {note === "" ? (
          // F-48: the quiet button draws an outline (FR-1), so it starts on
          // the gutter like the stars, not pulled 10 px into it.
          <Button
            variant="quiet"
            className="self-start"
            onClick={() => openEditor()}
          >
            Add a note
          </Button>
        ) : (
          <button
            type="button"
            onClick={() => openEditor()}
            aria-label={`Edit your note: ${note}`}
            data-slot="review-note"
            className="-mx-1 block min-h-11 rounded-md px-1 pt-1 pb-0.5 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
          >
            <span className="t-quote line-clamp-4 whitespace-pre-line">
              “{note}”
            </span>
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      id="your-review"
      data-testid="your-rating"
      aria-label="Your rating"
      className="flex flex-col gap-3"
    >
      {/* R with the editor open focuses these stars (F-80): it never
          presses Save. */}
      <div ref={stars} data-item-key="r" data-item-key-action="focus">
        <RatingInput
          value={score}
          onChange={handleRatingClick}
          disabled={isPending}
          label="Your score"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <RichTextEditor
          key={restores}
          label="Your note"
          placeholder="What did you think of it?"
          initialText={text}
          onChange={setText}
        />
        {/* PEOPLE-6 (L10): who reads a rating and its note. */}
        <p className="t-cap m-0 text-ink-2">
          Everyone on Cellar Assistant can read this
        </p>
      </div>
      {error !== null && (
        <p role="alert" className="t-body text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <LoadingButton
          onClick={handleClick}
          disabled={!canSubmit}
          loading={isPending}
        >
          {editing ? "Save" : "Add"}
        </LoadingButton>
        <Button variant="outline" disabled={isPending} onClick={cancel}>
          Cancel
        </Button>
        {/* ITEM-24: a rating needs stars, so say why Add waits. */}
        {!canSubmit && (
          <p className="t-cap m-0 text-ink-2">Pick stars to save</p>
        )}
        {editing && (
          <Button
            variant="quiet-muted"
            className="ml-auto"
            disabled={isPending}
            onClick={handleDelete}
          >
            Remove rating
          </Button>
        )}
      </div>
    </section>
  );
};

/** Which star was tapped, 1 to 5; undefined for a key press or the gap. */
function tappedStar(target: EventTarget): number | undefined {
  const star =
    target instanceof Element ? target.closest('[data-slot="star"]') : null;
  if (star?.parentElement == null) return undefined;
  return Array.from(star.parentElement.children).indexOf(star) + 1;
}

/** The stars' button, named as the cellar's are. */
const ratingName = (name: string | undefined, score: number | null): string => {
  if (name === undefined)
    return score === null ? "Rate it" : "Change your rating";
  return score === null
    ? `Rate ${name}`
    : `Your rating for ${name}, ${formatKitScore(score)}, change it`;
};

/** The saved row, as the form reads a review. */
function reviewOf(data: FragmentOf<typeof ItemReviewFragment>): Review {
  const row = readFragment(ItemReviewFragment, data);
  return {
    id: row.id,
    score: row.score,
    text: richTextFromReviewText(row.text),
  };
}
