/**
 * The pinned rows at the top of Lists (LST-48, WALK-22, STATES-6, H-49):
 * Top rated, Favorites and Want to try in one panel, each with its count
 * when it has one. They stay on a first run and while the index loads; a
 * count that could not be read (or is 0) is left off, the row never is.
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

export function ListPins({ counts }: { counts: ListPinCounts | null }) {
  return (
    <nav aria-label="Pinned lists">
      <ul
        data-slot="list-pins"
        className="m-0 list-none overflow-hidden rounded-lg border border-edge bg-card p-0"
      >
        {LIST_PINS.map(({ key, label, href, icon: Icon }, index) => {
          const count = counts?.[key] ?? null;
          return (
            <li key={key} className="relative">
              {index > 0 && (
                <span
                  aria-hidden
                  className="absolute top-0 right-0 left-13 h-px bg-edge"
                />
              )}
              <Link
                href={href}
                underline="none"
                className="flex min-h-12 items-center gap-4 pr-3 pl-4 outline-none transition-colors duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised [@media(hover:hover)]:hover:bg-raised"
              >
                <Icon
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 shrink-0 text-ink-2"
                />
                <span className="t-body min-w-0 flex-1 text-ink">{label}</span>
                {count !== null && count > 0 && (
                  <span className="t-cap tabular text-ink-3">{count}</span>
                )}
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 shrink-0 text-ink-3"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
