/**
 * The pinned rows at the top of Lists (LST-48, WALK-22, STATES-6, H-49):
 * Top rated, Favorites and Want to try in one panel, each with its count
 * when it has one. They stay on a first run and while the index loads; a
 * count that could not be read is left off, the row never is.
 *
 * On a phone a count of 0 is left off too. From `md` they head the 280 left
 * column (Lists-desktop `index`, DSB-44): a first run reads 0 on each
 * (`index-empty`, DSB-49), a loading index draws a skeleton for each count
 * (`index-loading`), and an index that failed draws the rows without counts
 * (`index-error`, Q-41).
 */

import {
  type AppIcon,
  ChevronRight,
  ICON_STROKE,
  Leaderboard,
  Love,
  WantToTry,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ListPinCounts } from "./queries";

export const LIST_PINS: readonly {
  key: keyof ListPinCounts;
  label: string;
  href: string;
  icon: AppIcon;
}[] = [
  { key: "topRated", label: "Top rated", href: "/rankings", icon: Leaderboard },
  { key: "favorites", label: "Favorites", href: "/favorites", icon: Love },
  {
    key: "wantToTry",
    label: "Want to try",
    href: "/want-to-try",
    icon: WantToTry,
  },
];

/** One row of the pins or the Sections panel: 48 high, its divider at 52. */
export const PIN_ROW =
  "flex min-h-12 items-center gap-4 pr-3 pl-4 outline-none transition-colors duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised md:gap-3 md:pr-4 md:pl-3 [@media(hover:hover)]:hover:bg-raised";

/** The pins' and Sections' panel. */
export const PIN_PANEL = "m-0 list-none overflow-hidden rounded-lg bg-card p-0";

/** A divider above every row but the first, from the given left inset. */
export function PinDivider({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("absolute top-0 right-0 left-13 h-px bg-edge", className)}
    />
  );
}

export function ListPins({
  counts,
  loading = false,
}: {
  /** `null` draws the rows without counts (not read, or failed). */
  counts: ListPinCounts | null;
  /** The index is still loading: each count is a skeleton. */
  loading?: boolean;
}) {
  return (
    <nav aria-label="Pinned lists">
      <ul data-slot="list-pins" className={PIN_PANEL}>
        {LIST_PINS.map(({ key, label, href, icon: Icon }, index) => {
          const count = loading ? null : (counts?.[key] ?? null);
          return (
            <li key={key} className="relative">
              {index > 0 && <PinDivider />}
              <Link href={href} underline="none" className={PIN_ROW}>
                <span className="flex shrink-0 items-center justify-center md:size-7">
                  <Icon
                    aria-hidden
                    strokeWidth={ICON_STROKE}
                    className="size-5 text-ink-2"
                  />
                </span>
                <span className="t-body min-w-0 flex-1 text-ink">{label}</span>
                {loading && (
                  <Skeleton
                    data-slot="pin-count-wait"
                    className="hidden h-2.5 w-5.5 md:block"
                  />
                )}
                {count !== null && count > 0 && (
                  <span className="t-cap tabular text-ink-3">{count}</span>
                )}
                {count === 0 && (
                  // A phone leaves a 0 off (LST-48: it is not in the text at
                  // all); Lists-desktop draws it, as decoration, from md.
                  <span
                    aria-hidden
                    data-slot="pin-count-zero"
                    className="t-cap tabular hidden text-ink-3 md:inline md:before:content-['0']"
                  />
                )}
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 shrink-0 text-ink-3 md:size-4"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
