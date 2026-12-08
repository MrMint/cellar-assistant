/**
 * The Palate Passport's numbers, for /me/stamps (`MeStamps`). The list's
 * Insights tab no longer draws the passport (LST-22, H5-57).
 */
import type { TierListInsightsItem } from "../types";
import { evaluateBadges, type PalatePassportBadge } from "./badges";

export interface PalatePassportStats {
  uniqueCountries: number;
  uniqueRegions: number;
  uniqueCategories: number;
  topCountry: string | null;
  topCategory: string | null;
  badges: PalatePassportBadge[];
}

function topByFrequency(
  items: TierListInsightsItem[],
  key: "countryCode" | "primaryCategory",
): string | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    const val = item[key];
    if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
  }
  let top: string | null = null;
  let max = 0;
  for (const [val, count] of Array.from(counts.entries())) {
    if (count > max) {
      max = count;
      top = val;
    }
  }
  return top;
}

export function computePalatePassport(
  items: TierListInsightsItem[],
): PalatePassportStats {
  const countries = new Set(items.map((i) => i.countryCode).filter(Boolean));
  const regions = new Set(items.map((i) => i.region).filter(Boolean));
  const categories = new Set(
    items.map((i) => i.primaryCategory).filter(Boolean),
  );

  return {
    uniqueCountries: countries.size,
    uniqueRegions: regions.size,
    uniqueCategories: categories.size,
    topCountry: topByFrequency(items, "countryCode"),
    topCategory: topByFrequency(items, "primaryCategory"),
    badges: evaluateBadges(items),
  };
}
