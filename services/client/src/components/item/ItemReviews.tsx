"use client";

import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ICON_STROKE,
  Me,
  People,
} from "@/components/app/icons";
import { RatingDisplay } from "@/components/app/RatingInput";
import { UserAvatar } from "@/components/app/UserAvatar";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { pageOf } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { cn } from "@/lib/utils";
import { RichTextDisplay } from "../common/RichTextDisplay";
import { Timestamp } from "../common/Timestamp";
import { reviewFromRow } from "./adapter";
import { ItemPageReviewFragment, ItemReviewsPageQuery } from "./fragments";
import { FriendsRatingsCell } from "./friends/FriendsRatingsSheet";
import type { ScoreSummary } from "./item-page-model";
import { LoadingButton } from "./LoadingButton";
import { tasteScore } from "./TasteHeader";

export type Review = {
  id: string;
  score?: number;
  user: {
    displayName: string;
    avatarUrl: string;
  };
  /** Serialized Lexical state (`richTextFromReviewText`), or null. */
  text?: string | null;
  createdAt: string;
};

export type ItemReviewsProps = {
  reviews: Review[];
  /** Paging, which the old list did not have: the first page is the server's. */
  itemId?: string;
  type?: ApiItemType;
  endCursor?: string | null;
  hasNextPage?: boolean;
  /** Everyone's average and count (`Item.score`), when the page has it. */
  everyone?: ScoreSummary | null;
  /** The viewer's friends' average and count (`Item.friendsScore`). */
  friends?: ScoreSummary | null;
  /**
   * The page, not the pane: from `md` the desktop board's "Friends and
   * everyone" (Cellars-desktop `item`, H5C-item-2) — the heading over one
   * card of two rows, Friends (opens their ratings) and Everyone (opens the
   * reviews in place), each with its count, stars and average.
   */
  wide?: boolean;
};

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * The header's "4.0 (4)": the page's own summary when it has one, else the
 * average of the reviews in hand — only once every one of them is loaded, so
 * a first page never passes for everyone.
 */
export function everyoneSummary(
  reviews: readonly Pick<Review, "score">[],
  given: ScoreSummary | null | undefined,
  complete: boolean,
): ScoreSummary | null {
  if (given != null && given.count > 0 && given.average !== null) return given;
  if (!complete) return null;
  const scores = reviews
    .map((review) => review.score)
    .filter((score): score is number => typeof score === "number");
  if (scores.length === 0) return null;
  return {
    average: scores.reduce((sum, score) => sum + score, 0) / scores.length,
    count: scores.length,
  };
}

/** "Maya Chen", "Maya Chen and Omar Haddad", "Maya Chen and 2 others". */
export function whoRated(
  reviews: readonly Pick<Review, "user">[],
  count: number,
): string {
  const first = reviews[0]?.user.displayName ?? "";
  const rest = Math.max(count, reviews.length) - 1;
  if (rest <= 0) return first;
  if (rest === 1 && reviews[1] !== undefined)
    return `${first} and ${reviews[1].user.displayName}`;
  return `${first} and ${rest} ${rest === 1 ? "other" : "others"}`;
}

/**
 * `82450ad1:src/components/item/ItemReviews.tsx`, restored.
 *
 * Author via `ItemReview.user` (G4). The date is `common/Timestamp` rather
 * than date-fns' `MM/dd/yyyy` — the hydration rule (`hydration-safety.test.ts`)
 * — so it reads in the viewer's own locale. Text goes through
 * `richTextFromReviewText` in the adapter, so migrated Lexical rows, the
 * rewrite's `{ body }` rows and plain strings all render (decision 6).
 *
 * Added: "Show more reviews". The old page fetched every review; the API pages
 * at 20, and a list that silently stops at 20 would be worse than either.
 */
export const ItemReviews = ({
  reviews,
  itemId,
  type,
  endCursor = null,
  hasNextPage = false,
  everyone = null,
  friends = null,
  wide = false,
}: ItemReviewsProps) => {
  // Hearts and reviews refresh the page: the list takes the server's new first
  // page and keeps the pages Show more loaded (R-28).
  const initial = useMemo(
    () => ({ rows: reviews, endCursor, hasNextPage }),
    [reviews, endCursor, hasNextPage],
  );
  const initialArgs = useMemo(
    () => ({ itemId: itemId ?? "", type: type ?? ("WINE" as const) }),
    [itemId, type],
  );
  const list = usePagedConnection({
    query: ItemReviewsPageQuery,
    variables: (args: { itemId: string; type: ApiItemType }, after) => ({
      itemId: args.itemId,
      type: args.type,
      after: after ?? "",
    }),
    select: (data) => {
      const result = unwrapResult(data?.item, "QueryItemSuccess");
      return pageOf(
        result.ok ? { ok: true, data: result.data.data.reviews } : result,
        (edge) =>
          reviewFromRow(readFragment(ItemPageReviewFragment, edge.node)),
      );
    },
    initial,
    followInitial: true,
    initialArgs,
  });

  const all = list.rows;
  const [open, setOpen] = useState(false);
  if (all.length === 0) return null;
  const summary = everyoneSummary(all, everyone, !list.hasMore);
  const canPage = itemId !== undefined && type !== undefined;
  const friendsRow =
    wide &&
    friends !== null &&
    friends.count > 0 &&
    friends.average !== null &&
    itemId !== undefined &&
    type !== undefined
      ? { average: friends.average, count: friends.count }
      : null;

  // ITM-10 / O-8, Cellars-Pour `page`: "Everyone" is one collapsed panel —
  // the average and how many rated it, then a row of faces and "Name and 2
  // others". The row opens the reviews themselves, in place.
  return (
    <section
      id="reviews"
      aria-label={wide ? undefined : "Everyone's ratings"}
      aria-labelledby={wide ? "everyone-label" : undefined}
      data-testid="everyone"
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-edge bg-card p-4",
        wide && "md:gap-3 md:border-0 md:bg-transparent md:p-0",
      )}
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h2
          id={wide ? "everyone-label" : undefined}
          className="t-quote font-light text-ink"
        >
          {wide ? (
            <>
              <span className="md:hidden">Everyone</span>
              <span className="hidden md:inline">Friends and everyone</span>
            </>
          ) : (
            "Everyone"
          )}
        </h2>
        {summary !== null && summary.average !== null && (
          <span
            className={cn(
              "flex min-w-0 items-center gap-1 text-ink-2",
              wide && "md:hidden",
            )}
          >
            <People
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 text-glyph"
            />
            <span className="t-head tabular">
              {tasteScore(summary.average)}
            </span>
            <span className="t-cap tabular text-ink-3">({summary.count})</span>
            <span className="sr-only">
              {` average from ${plural(summary.count, "rating", "ratings")}`}
            </span>
          </span>
        )}
      </div>
      <div
        data-slot="everyone-card"
        className={cn(
          "flex flex-col gap-2",
          wide &&
            "md:gap-0 md:overflow-hidden md:rounded-lg md:border md:border-edge md:bg-card",
        )}
      >
        {friendsRow !== null && itemId !== undefined && type !== undefined && (
          <FriendsRatingsCell
            itemId={itemId}
            itemType={type}
            label={`Friends: ${plural(friendsRow.count, "rating", "ratings")}, average ${tasteScore(friendsRow.average)}`}
            className={cn(ROW, "hidden md:flex")}
            tone="row"
          >
            <RowBody
              glyph={People}
              title="Friends"
              count={friendsRow.count}
              average={friendsRow.average}
            />
          </FriendsRatingsCell>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="everyone-reviews"
          onClick={() => {
            feedback("tick");
            setOpen((was) => !was);
          }}
          className={cn(
            "-mx-4 flex min-h-11 items-center gap-2.5 px-4 py-1 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised",
            wide && "md:hidden",
          )}
        >
          <span aria-hidden className="flex shrink-0">
            {all.slice(0, 3).map((x, i) => (
              <UserAvatar
                key={x.id}
                avatarUrl={x.user.avatarUrl}
                displayName={x.user.displayName}
                size="sm"
                className={cn("ring-2 ring-card", i > 0 && "-ml-1.5")}
              />
            ))}
          </span>
          <span className="t-body min-w-0 flex-1 truncate">
            {whoRated(all, summary?.count ?? all.length)}
          </span>
          <ChevronDown
            aria-hidden
            strokeWidth={ICON_STROKE}
            className={cn(
              "size-5 shrink-0 text-glyph transition-transform duration-(--ca-dur-short) ease-standard motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </button>
        {wide && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls="everyone-reviews"
            onClick={() => {
              feedback("tick");
              setOpen((was) => !was);
            }}
            className={cn(
              ROW,
              "hidden md:flex",
              friendsRow !== null && "border-rule border-t",
            )}
          >
            <RowBody
              glyph={Me}
              title="Everyone"
              count={summary?.count ?? all.length}
              average={summary?.average ?? null}
              open={open}
            />
          </button>
        )}
        {open && (
          <div id="everyone-reviews" className="flex flex-col">
            <ul
              className={cn(
                "-mx-4 flex flex-col border-rule border-t",
                wide && "md:mx-0",
              )}
            >
              {all.map((x) => (
                <li
                  key={x.id}
                  className="flex flex-col gap-1.5 px-4 py-3 not-first:border-rule not-first:border-t"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <UserAvatar
                      avatarUrl={x.user.avatarUrl}
                      displayName={x.user.displayName}
                      aria-hidden
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="t-head truncate text-ink">
                        {x.user.displayName}
                      </span>
                      <RatingDisplay value={x.score} size="md" />
                    </span>
                    {/* One line beside the stars: "Oct 8, 2026" wrapped at 390px. */}
                    <span className="t-cap shrink-0 whitespace-nowrap text-ink-2">
                      <Timestamp iso={x.createdAt} precision="date" />
                    </span>
                  </span>
                  {x.text !== null && x.text !== undefined && (
                    <RichTextDisplay text={x.text} />
                  )}
                </li>
              ))}
            </ul>
            {list.hasMore && canPage && (
              <LoadingButton
                variant="quiet"
                className="self-start"
                loading={list.status === "loadingMore"}
                onClick={() => void list.loadMore()}
              >
                {list.failure === null ? "Show more reviews" : "Try again"}
              </LoadingButton>
            )}
          </div>
        )}
      </div>
      {list.failure !== null && (
        <p role="alert" className="t-cap text-destructive">
          {list.failure.message}
        </p>
      )}
    </section>
  );
};

const ROW =
  "min-h-16 w-full items-center gap-3 px-4 py-2 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised";

/** One desktop row: glyph, "Friends" over "3 ratings", stars and "3.8", ›. */
function RowBody({
  glyph: Glyph,
  title,
  count,
  average,
  open,
}: {
  glyph: typeof People;
  title: string;
  count: number;
  average: number | null;
  open?: boolean;
}) {
  return (
    <>
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-raised"
      >
        <Glyph strokeWidth={ICON_STROKE} className="size-4 text-glyph" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="t-body truncate">{title}</span>
        <span className="t-cap tabular truncate text-ink-2">
          {plural(count, "rating", "ratings")}
        </span>
      </span>
      {average !== null && (
        <span className="flex shrink-0 items-center gap-2">
          <RatingDisplay value={average} size="sm" />
          <span className="t-head tabular">{tasteScore(average)}</span>
        </span>
      )}
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className={cn(
          "size-5 shrink-0 text-glyph transition-transform duration-(--ca-dur-short) ease-standard motion-reduce:transition-none",
          open === true && "rotate-90",
        )}
      />
    </>
  );
}
