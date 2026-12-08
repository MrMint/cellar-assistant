"use client";

/**
 * The Palate Passport on Me's Stamps page (W3-4). It counts the places on
 * the viewer's own place lists, and says so: the stamps above it count
 * drinks, so "Regions" alone beside an earned "50+ regions" stamp read as a
 * contradiction. Each count names its noun with the right plural ("1
 * region"), the numbers are the real ones from the first paint (no count-up
 * from 0, which a screenshot or a slow phone caught as "0 Countries ·
 * Most visited: US"), and the most-visited country is named, not coded.
 *
 * Then the badges: earned first, the locked ones dimmed, and the nearest
 * one still to earn.
 */
import {
  type AppIcon,
  Category,
  ICON_STROKE,
  Layers,
  Place,
  Public,
  Star,
  ThumbsDown,
  Trending,
} from "@/components/app/icons";
import { StatGrid, StatTile } from "@/components/app/parts/StatTile";
import type { PalatePassportStats } from "@/components/tier-list/insights/computeInsightsStats";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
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
      label: plural(stats.uniqueRegions, "region", "regions"),
    },
    {
      key: "kinds",
      value: stats.uniqueCategories,
      label: plural(stats.uniqueCategories, "kind of place", "kinds of place"),
      ...(stats.topCategory && stats.uniqueCategories > 0
        ? { detail: `Most: ${formatPlaceCategory(stats.topCategory)}` }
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
          Palate Passport
        </h2>
        <p className="t-cap m-0 text-ink-2">The places on your lists</p>
      </div>

      <StatGrid className="sm:grid-cols-3">
        {tiles.map((tile) => (
          <div key={tile.key} data-passport={tile.key} className="contents">
            <StatTile
              value={tile.value}
              label={tile.label}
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
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {[...earned, ...locked].map((badge) => {
            const BadgeIcon = BADGE_ICONS[badge.icon];
            return (
              <li key={badge.id}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      // Focusable, so a keyboard reaches the description too.
                      tabIndex={0}
                      data-earned={badge.earned ? "true" : "false"}
                      variant={badge.earned ? "secondary" : "outline"}
                      className={cn(
                        "t-cap h-7 px-2.5 [&>svg]:size-3.5",
                        badge.earned
                          ? "bg-success/15 text-success"
                          : "text-ink-2 opacity-45",
                      )}
                    >
                      {BadgeIcon && (
                        <BadgeIcon aria-hidden strokeWidth={ICON_STROKE} />
                      )}
                      {badge.label}
                      {/* Dimmed is not a word: say which ones are earned. */}
                      <span className="sr-only">
                        {badge.earned ? ", earned" : ", not earned yet"}
                      </span>
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>{badge.description}</TooltipContent>
                </Tooltip>
              </li>
            );
          })}
        </ul>
        {closest?.progress && (
          <p className="t-cap m-0 text-ink-2">
            {closest.progress.target - closest.progress.current} away from{" "}
            <span className="text-ink">{closest.label}</span>
          </p>
        )}
      </div>
    </div>
  );
}
