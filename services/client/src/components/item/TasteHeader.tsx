import { ICON_STROKE, People } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { RATING_MAX } from "@/components/common/rating/rating";
import { Timestamp } from "@/components/common/Timestamp";
import { cn } from "@/lib/utils";
import { FriendsRatingsCell } from "./friends/FriendsRatingsSheet";
import type { TasteCell } from "./item-page-model";

/**
 * F-151: a taste-header score, always to one decimal ("4.0", not "4"), as
 * the board draws it, clamped to the scale.
 */
export const tasteScore = (value: number): string =>
  (Math.round(Math.min(RATING_MAX, Math.max(0, value)) * 10) / 10).toFixed(1);

/**
 * What a screen reader hears for a compare cell: "Friends 4.2 out of 5,
 * 3 friends", "Everyone: 4.0 out of 5, 4 ratings", or "Friends: No friends'
 * ratings". It holds the cell's drawn words in order, the score written as
 * drawn, so a voice user can say what they see (WCAG 2.5.3).
 */
export const tasteCellLabel = (cell: TasteCell): string =>
  cell.value === null
    ? `${cell.label}: ${cell.note}`
    : `${cell.label}${cell.key === "friends" ? "" : ":"} ${tasteScore(cell.value)} out of 5, ${cell.note}`;

/**
 * The taste header (Cellars-Pour): **Your rating** on the left, and on the
 * right the two numbers to compare it with — "Friends 4.3" and everyone's
 * "4.0 (3)". A number nobody gave is a dash, never a zero (Friends, with no
 * friend's rating, is left out: F-121), and no match
 * percentage or prediction: each figure is an average of reviews somebody
 * wrote (design §3.7). Your own stars sit under it, on the page.
 *
 * Each part is a link down the page — yours to your review, Everyone to the
 * reviews — so the header is also the way to rate. Friends, once a friend
 * has rated it, opens the Friends' ratings sheet instead (F-154,
 * Cellars-Pour); with no item to read it for, it stays a link.
 */
export function TasteHeader({
  cells,
  itemId,
  itemType,
  ratedAt = null,
  wide = false,
}: {
  cells: readonly TasteCell[];
  itemId?: string;
  itemType?: ApiItemType;
  /** F-151: when you rated it ("Your rating · Nov 3"); null for no date. */
  ratedAt?: string | null;
  /**
   * The page, not the pane: from `md` the compare figures are left out — the
   * desktop board draws them in "Friends and everyone" (H5C-item-2).
   */
  wide?: boolean;
}) {
  const you = cells.find((cell) => cell.key === "you");
  const friends = cells.find((cell) => cell.key === "friends");
  // F-151: when everyone's figure is the friends' own (same average, same
  // count), it is one number said twice; the header says it once. F-121
  // (FI2-14, FR-12): no board draws "Friends –", so with no friend's rating
  // the Friends figure is left out rather than drawn as a dash.
  const others = cells.filter(
    (cell) =>
      cell.key !== "you" &&
      !(cell.key === "friends" && cell.value === null) &&
      !(
        cell.key === "everyone" &&
        friends?.value != null &&
        cell.value === friends.value &&
        countOf(cell.note) === countOf(friends.note)
      ),
  );
  return (
    <nav
      aria-label="Ratings"
      data-testid="taste-header"
      // R-540: at 320 the two parts fit side by side, or the figures go under.
      className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 min-[375px]:gap-x-3"
    >
      {you !== undefined && (
        <Link
          underline="none"
          href={you.href}
          data-cell={you.key}
          className={cn(
            LINK,
            "t-cap shrink-0 whitespace-nowrap font-semibold text-ink-2",
          )}
        >
          Your rating
          {/* F-118 (W2-8): the dot is its own spaced span — a leading space
              inside the inline-flex link collapses ("Your rating· May 3"). */}
          {you.value !== null && ratedAt !== null && (
            <>
              <span aria-hidden className="mx-1 font-normal">
                ·
              </span>
              <span className="num font-normal">
                <Timestamp iso={ratedAt} precision="date" />
              </span>
            </>
          )}
          {/* Named by its own text, the date as drawn, and then the score,
              which the stars below draw. */}
          <span className="sr-only">
            {you.value === null
              ? ", rate it"
              : `, ${tasteScore(you.value)} out of 5`}
          </span>
        </Link>
      )}
      <span
        data-slot="taste-compare"
        className={cn(
          "flex min-w-0 items-center gap-2 min-[375px]:gap-4",
          wide && "md:hidden",
        )}
      >
        {others.map((cell) => {
          const body = (
            <>
              {cell.key === "friends" ? (
                <span aria-hidden>Friends</span>
              ) : (
                <People
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-4 text-ink-3"
                />
              )}
              <span
                aria-hidden
                className={cn(
                  "t-head tabular leading-none",
                  cell.value === null ? "text-ink-3" : "text-ink",
                )}
              >
                {cell.value === null ? "–" : tasteScore(cell.value)}
              </span>
              {cell.key === "everyone" && cell.value !== null && (
                <span aria-hidden className="tabular text-ink-3">
                  ({countOf(cell.note)})
                </span>
              )}
            </>
          );
          const className = cn(LINK, "t-cap gap-1.5 text-ink-2");
          if (
            cell.key === "friends" &&
            cell.value !== null &&
            itemId !== undefined &&
            itemType !== undefined
          ) {
            return (
              <FriendsRatingsCell
                key={cell.key}
                itemId={itemId}
                itemType={itemType}
                label={tasteCellLabel(cell)}
                className={className}
              >
                {body}
              </FriendsRatingsCell>
            );
          }
          return (
            <Link
              underline="none"
              key={cell.key}
              href={cell.href}
              aria-label={tasteCellLabel(cell)}
              data-cell={cell.key}
              className={className}
            >
              {body}
            </Link>
          );
        })}
      </span>
    </nav>
  );
}

const LINK =
  "inline-flex min-h-11 min-w-0 items-center rounded-md outline-none transition-colors duration-(--ca-dur-short) ease-standard focus-visible:ring-[3px] focus-visible:ring-ring/50 active:text-ink";

/** "12 ratings" → "12": the count the note already carries. */
const countOf = (note: string): string => note.split(" ")[0] ?? note;
