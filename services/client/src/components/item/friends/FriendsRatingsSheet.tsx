"use client";

import { type ReactNode, useMemo, useState } from "react";
import { useQuery } from "urql";
import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { UserAvatar } from "@/components/app/UserAvatar";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  type FriendRatingRow,
  type FriendReview,
  friendRatingRows,
  ItemFriendsRatingsQuery,
} from "./friends-ratings";

/**
 * One friend's row: avatar, name, their stars and score, and the chevron
 * that says the row goes to the friend (H5-145, the kit's row-to-page).
 */
export function FriendRatingLink({ row }: { row: FriendRatingRow }) {
  return (
    <li>
      <Link
        href={row.href}
        onClick={() => feedback("tick")}
        className="flex min-h-14 items-center gap-3 px-4 transition-colors duration-(--ca-dur-short) ease-standard focus-visible:-outline-offset-2 active:bg-raised"
      >
        <UserAvatar
          avatarUrl={row.avatarUrl}
          displayName={row.name}
          aria-hidden
        />
        <span className="t-head min-w-0 flex-1 truncate text-ink">
          {row.name}
        </span>
        <Stars value={row.score} tone="other" size="sm" />
        <span className="t-head tabular w-7 text-right text-ink">
          {formatKitScore(row.score)}
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
      </Link>
    </li>
  );
}

/**
 * F-154, Cellars-Pour "Friends' ratings": the taste header's Friends cell as
 * a button, and the sheet it opens — one row per friend who rated it, their
 * stars (ink, not gold: gold is yours alone) and score, each to the friend.
 * Nothing is read until the sheet is first asked for.
 */
export function FriendsRatingsCell({
  itemId,
  itemType,
  label,
  className,
  tone = "link",
  children,
}: {
  itemId: string;
  itemType: ApiItemType;
  /**
   * "link": the phone's compact Friends figure (`.cmpb`), act-ink as the
   * board draws it. "row": the desktop card row (F-85, W-b-23), in ink like
   * the Everyone row beside it, its shape and chevron saying it opens.
   */
  tone?: "link" | "row";
  /** What a screen reader hears for the cell (`tasteCellLabel`). */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        data-cell="friends"
        // ITM-53 (Cellars-Pour page, `.cmpb`): tappable text looks tappable
        // — the Friends average is act-ink, the word and the figure alike.
        className={cn(
          className,
          tone === "link" && "text-act-ink [&_*]:text-act-ink",
        )}
        onClick={() => {
          feedback("tick");
          setAsked(true);
          setOpen(true);
        }}
      >
        {children}
      </button>
      {asked && (
        <FriendsRatingsSheet
          open={open}
          onOpenChange={setOpen}
          itemId={itemId}
          itemType={itemType}
        />
      )}
    </>
  );
}

function FriendsRatingsSheet({
  open,
  onOpenChange,
  itemId,
  itemType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemId: string;
  itemType: ApiItemType;
}) {
  const [reviews, reexecute] = useQuery({
    query: ItemFriendsRatingsQuery,
    variables: { itemId, type: itemType },
    pause: !open,
  });

  const rows = useMemo(() => {
    const item = reviews.data?.item;
    if (item?.__typename !== "QueryItemSuccess") return null;
    const list: FriendReview[] = item.data.friendsReviews.edges.map(
      (edge) => edge.node,
    );
    return friendRatingRows(list);
  }, [reviews.data]);

  const failed =
    reviews.error !== undefined ||
    (reviews.data !== undefined &&
      reviews.data.item.__typename !== "QueryItemSuccess");

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Friends’ ratings"
    >
      {rows === null && failed ? (
        <div className="flex flex-col items-start gap-2 py-4">
          <p role="alert" className="t-body text-ink-2">
            Couldn’t load your friends’ ratings.
          </p>
          <Button
            variant="quiet"
            className="-ml-2.5"
            onClick={() => reexecute({ requestPolicy: "network-only" })}
          >
            Try again
          </Button>
        </div>
      ) : rows === null ? (
        // Rows the height of the real ones, so the sheet does not jump when
        // they arrive (visual audit 10).
        <ul aria-busy className="-mx-4 flex flex-col">
          <li className="sr-only">Loading your friends’ ratings…</li>
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              aria-hidden
              className="flex min-h-14 items-center gap-3 px-4"
            >
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-24" />
            </li>
          ))}
        </ul>
      ) : rows.length === 0 ? (
        <p className="t-body py-4 text-ink-2">No friends have rated it yet.</p>
      ) : (
        <ul className="-mx-4 flex flex-col">
          {rows.map((row) => (
            <FriendRatingLink key={row.id} row={row} />
          ))}
        </ul>
      )}
    </ResponsiveDialog>
  );
}
