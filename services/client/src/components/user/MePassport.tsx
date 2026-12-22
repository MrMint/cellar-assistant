"use client";

/**
 * The Palate passport on Me's Stamps page (W3-4). It counts the places on
 * the viewer's own place lists, and says so: the stamps above it count
 * drinks, so "regions" here beside an earned "50+ regions" stamp read as a
 * contradiction. Each count names its noun with the right plural ("1
 * country"), the numbers are the real ones from the first paint (no count-up
 * from 0, which a screenshot or a slow phone caught as "0 Countries ·
 * Most visited: US"), and the most-visited country is named, not coded.
 *
 * Then the badges, a row each that says what earns it (a phone has no
 * tooltip): earned first, the rest with a lock and how far along they are,
 * and the nearest one still to earn.
 */
import {
  type AppIcon,
  Category,
  ICON_STROKE,
  Layers,
  Lock,
  Place,
  Public,
  Star,
  ThumbsDown,
  Trending,
} from "@/components/app/icons";
import { ListRow } from "@/components/app/Page";
import { StatGrid, StatTile } from "@/components/app/parts/StatTile";
import type { PalatePassportBadge } from "@/components/tier-list/insights/badges";
import type { PalatePassportStats } from "@/components/tier-list/insights/computeInsightsStats";
import { Badge } from "@/components/ui/badge";
import { formatPlaceCategory } from "@/utilities/formatters";

const BADGE_ICONS: Record<string, AppIcon> = {
  globe: Public,
  category: Category,
  star: Star,
  layers: Layers,
  pin: Place,
  "thumbs-down": ThumbsDown,
};

const plural = (count: number, one: string, many: string): string =>
  count === 1 ? one : many;

const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "United States" for "US"; the code itself when it is not a region. */
export const countryName = (code: string): string => {
  try {
    return REGION_NAMES.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};

/** "Coffee shop" for "Coffee Shop". */
const sentenceCase = (text = ""): string =>
  text.charAt(0) + text.slice(1).toLowerCase();

/** "Earned", "1 of 5", or "Not yet" for a badge with no count to reach. */
const badgeStatus = ({ earned, progress }: PalatePassportBadge): string => {
  if (earned) return "Earned";
  return progress === null
    ? "Not yet"
    : `${progress.current} of ${progress.target}`;
};

/** "4 more countries for Globe trotter" (exported for tests). */
export const nextBadgeLine = (badge: PalatePassportBadge): string => {
  const left = (badge.progress?.target ?? 0) - (badge.progress?.current ?? 0);
  const [one, many] = badge.unit ?? ["", ""];
  return `${left} more ${plural(left, one, many)} for ${badge.label}`;
};

/** One passport tile: its number, its noun, and the line under it. */
export type PassportTile = {
  key: string;
  value: number;
  label: string;
  detail?: string;
};

/** The three tiles (pure; exported for tests). */
export function passportTiles(stats: PalatePassportStats): PassportTile[] {
  return [
    {
      key: "countries",
      value: stats.uniqueCountries,
      label: plural(stats.uniqueCountries, "country", "countries"),
      ...(stats.topCountry && stats.uniqueCountries > 0
        ? { detail: `Most visited: ${countryName(stats.topCountry)}` }
        : {}),
    },
    {
      key: "regions",
      value: stats.uniqueRegions,
      label: plural(stats.uniqueRegions, "state or area", "states or areas"),
    },
    {
      key: "kinds",
      value: stats.uniqueCategories,
      label: plural(stats.uniqueCategories, "kind of place", "kinds of place"),
      ...(stats.topCategory && stats.uniqueCategories > 0
        ? {
            detail: `Most: ${sentenceCase(formatPlaceCategory(stats.topCategory))}`,
          }
        : {}),
    },
  ];
}

export function MePassport({ stats }: { stats: PalatePassportStats }) {
  const tiles = passportTiles(stats);
  const earned = stats.badges.filter((b) => b.earned);
  const locked = stats.badges.filter((b) => !b.earned);
  // The locked badge nearest to earning (must have some progress).
  const closest = locked
    .filter((b) => b.progress && b.progress.current > 0)
    .sort((a, b) => {
      const ratioA = (a.progress?.current ?? 0) / (a.progress?.target ?? 1);
      const ratioB = (b.progress?.current ?? 0) / (b.progress?.target ?? 1);
      return ratioB - ratioA;
    })[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h2 id="me-passport-head" className="t-head m-0 text-ink">
          Palate passport
        </h2>
        <p className="t-cap m-0 text-ink-2">The places on your lists</p>
      </div>

      <StatGrid className="sm:grid-cols-3">
        {tiles.map((tile) => (
          <div key={tile.key} data-passport={tile.key} className="contents">
            <StatTile
              value={tile.value}
              label={tile.label}
              // Two tiles a row on a phone: the third takes its own whole row.
              className={
                tile.key === "kinds" ? "col-span-2 sm:col-span-1" : undefined
              }
              {...(tile.detail === undefined ? {} : { delta: tile.detail })}
            />
          </div>
        ))}
      </StatGrid>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1 text-ink-2">
          <Trending aria-hidden strokeWidth={ICON_STROKE} className="size-4" />
          <h3 className="t-body m-0">Badges</h3>
        </div>
        <ul className="m-0 flex list-none flex-col divide-y divide-rule overflow-hidden rounded-md border border-edge bg-card p-0">
          {[...earned, ...locked].map((badge) => {
            const BadgeIcon = badge.earned ? BADGE_ICONS[badge.icon] : Lock;
            return (
              <li key={badge.id} data-earned={badge.earned ? "true" : "false"}>
                <ListRow
                  leading={
                    BadgeIcon && (
                      <BadgeIcon
                        aria-hidden
                        strokeWidth={ICON_STROKE}
                        className="size-5"
                      />
                    )
                  }
                  title={badge.label}
                  description={
                    <span className="whitespace-normal">
                      {badge.description}
                    </span>
                  }
                  trailing={
                    <Badge variant="outline" className="t-cap text-ink-2">
                      {badgeStatus(badge)}
                    </Badge>
                  }
                />
              </li>
            );
          })}
        </ul>
        {closest !== undefined && (
          <p className="t-cap m-0 text-ink-2">{nextBadgeLine(closest)}</p>
        )}
      </div>
    </div>
  );
}
