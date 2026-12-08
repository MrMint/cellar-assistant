/**
 * The Insights tab's computed blocks (N-33, the boards' `nxFacts`): Shape,
 * Standouts, Top of each kind, Kinds and Cities you rank highest, Added by
 * month. Pure, so the honesty rules are tested as data.
 *
 * Honesty rules (Tier-list board): nothing below 3 entries; a kind or city
 * needs 4 entries to be ranked and 8 to be a standout; a standout is the
 * strongest group at 1.5 times the list's own share (top two bands, or the
 * bottom band); Added by month needs adds in 3 or more months. A block with
 * nothing to say is not drawn: each function returns empty (or null) then.
 */

import { categoryWords } from "@/components/map/core/map-places";
import type { TierListInsightsItem } from "../types";

export const NX_MIN = { page: 3, group: 4, standout: 8, lift: 1.5 } as const;

/** The five ranked bands, best first. Unrated (0) is not ranked. */
const RANKED = [5, 4, 3, 2, 1] as const;
export type RankedBand = (typeof RANKED)[number];

/** One entry, as the blocks read it. */
export interface InsightEntry {
  id: string;
  band: number;
  /** The list's own rank ("#12"); null while unrated. */
  rank: number | null;
  name: string;
  /** "Cocktail bar"; null when unknown. */
  kind: string | null;
  city: string | null;
  href: string | null;
  /** When it was put on the list (ISO); null when not known. */
  addedAt: string | null;
}

/** The page's own rows, where it passes them (they carry city and href). */
export interface PageEntry {
  id: string;
  band: number;
  position: number;
  name: string;
  href: string;
  facets?: { kind: string | null; city: string | null };
  addedAt?: string | null;
}

const byRank = <T extends { band: number }>(
  rows: readonly T[],
  position: (row: T, index: number) => number,
): Map<T, number> => {
  const ranked = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.band >= 1 && row.band <= 5)
    .sort(
      (a, b) =>
        b.row.band - a.row.band ||
        position(a.row, a.index) - position(b.row, b.index),
    );
  return new Map(ranked.map(({ row }, i) => [row, i + 1]));
};

const kindOf = (category: string | null): string | null =>
  category === null || category === "" || category === "unknown"
    ? null
    : categoryWords(category);

/**
 * The entries the blocks read: the page's rows when given (rank, city,
 * href), else the insights rows (band, kind; no city or link).
 */
export function insightEntries(
  items: readonly TierListInsightsItem[],
  page?: readonly PageEntry[] | null,
): InsightEntry[] {
  if (page !== undefined && page !== null) {
    const ranks = byRank(page, (row) => row.position);
    return page.map((row) => ({
      id: row.id,
      band: row.band,
      rank: ranks.get(row) ?? null,
      name: row.name,
      kind: row.facets?.kind ?? null,
      city: row.facets?.city ?? null,
      href: row.href,
      addedAt: row.addedAt ?? null,
    }));
  }
  const ranks = byRank(items, (_row, index) => index);
  return items.map((item) => ({
    id: item.id,
    band: item.band,
    rank: ranks.get(item) ?? null,
    name: item.name,
    kind: kindOf(item.primaryCategory),
    city: null,
    href: null,
    addedAt: null,
  }));
}

export interface BandCount {
  band: number;
  count: number;
}

/** Shape: the five bands' counts, best first; Unrated only when something is. */
export function shape(entries: readonly InsightEntry[]): BandCount[] {
  const count = (band: number) => entries.filter((e) => e.band === band).length;
  const rows: BandCount[] = RANKED.map((band) => ({
    band,
    count: count(band),
  }));
  const unrated = count(0);
  return unrated > 0 ? [...rows, { band: 0, count: unrated }] : rows;
}

/** A group's band mix, best first, for its bar. */
export type BandMix = { band: RankedBand; count: number }[];

const mixOf = (entries: readonly InsightEntry[]): BandMix =>
  RANKED.map((band) => ({
    band,
    count: entries.filter((e) => e.band === band).length,
  }));

const ranked = (entries: readonly InsightEntry[]) =>
  entries.filter((e) => e.rank !== null);

const isTop = (e: InsightEntry) => e.band >= 4;
const isBottom = (e: InsightEntry) => e.band === 1;

export type Facet = "kind" | "city";

const groupsBy = (
  entries: readonly InsightEntry[],
  facet: Facet,
): Map<string, InsightEntry[]> => {
  const groups = new Map<string, InsightEntry[]>();
  for (const entry of ranked(entries)) {
    const name = entry[facet];
    if (name === null || name === "") continue;
    const group = groups.get(name);
    if (group === undefined) groups.set(name, [entry]);
    else group.push(entry);
  }
  return groups;
};

export interface GroupRow {
  name: string;
  /** In the top two bands. */
  top: number;
  total: number;
  /** `top / total`, as a whole percent. */
  percent: number;
  mix: BandMix;
}

/**
 * Kinds (or Cities) you rank highest: each group of 4 or more, by its share
 * in the top two bands, then size, then name.
 */
export function rankedGroups(
  entries: readonly InsightEntry[],
  facet: Facet,
): GroupRow[] {
  const rows: (GroupRow & { share: number })[] = [];
  for (const [name, group] of Array.from(groupsBy(entries, facet))) {
    if (group.length < NX_MIN.group) continue;
    const top = group.filter(isTop).length;
    const share = top / group.length;
    rows.push({
      name,
      top,
      total: group.length,
      percent: Math.round(share * 100),
      share,
      mix: mixOf(group),
    });
  }
  rows.sort(
    (a, b) =>
      b.share - a.share || b.total - a.total || a.name.localeCompare(b.name),
  );
  return rows.map(({ share: _share, ...row }) => row);
}

export interface Standout {
  facet: Facet;
  name: string;
  /** Which end it stands out at. */
  end: "top" | "bottom";
  count: number;
  total: number;
  mix: BandMix;
}

/**
 * Standouts: the strongest group of 8 or more at the top (top two bands) and
 * at the bottom (the bottom band), each only at 1.5 times the list's own
 * share. At most two; none when nothing clears the bar.
 */
export function standouts(entries: readonly InsightEntry[]): Standout[] {
  const all = ranked(entries);
  if (all.length < NX_MIN.page) return [];
  const out: Standout[] = [];
  for (const [end, test] of [
    ["top", isTop],
    ["bottom", isBottom],
  ] as const) {
    const listShare = all.filter(test).length / all.length;
    let best: (Standout & { share: number }) | null = null;
    for (const facet of ["kind", "city"] as const) {
      for (const [name, group] of Array.from(groupsBy(entries, facet))) {
        if (group.length < NX_MIN.standout) continue;
        const count = group.filter(test).length;
        const share = count / group.length;
        if (count === 0 || share < listShare * NX_MIN.lift) continue;
        if (best === null || share > best.share) {
          best = {
            facet,
            name,
            end,
            count,
            total: group.length,
            mix: mixOf(group),
            share,
          };
        }
      }
    }
    if (best !== null) {
      const { share: _share, ...standout } = best;
      out.push(standout);
    }
  }
  return out;
}

/** Top of each kind: each kind's best-ranked entry, best first. */
export function topOfEachKind(
  entries: readonly InsightEntry[],
): InsightEntry[] {
  const best = new Map<string, InsightEntry>();
  for (const entry of ranked(entries)) {
    if (entry.kind === null) continue;
    const held = best.get(entry.kind);
    if (held === undefined || (entry.rank ?? 0) < (held.rank ?? 0)) {
      best.set(entry.kind, entry);
    }
  }
  return Array.from(best.values()).sort(
    (a, b) => (a.rank ?? 0) - (b.rank ?? 0),
  );
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface MonthBar {
  /** "Dec" */
  label: string;
  count: number;
}

export interface AddedByMonth {
  /** "Dec 2025 – Nov 2026" */
  range: string;
  months: MonthBar[];
  /** The tallest bar's index (the first, on a tie). */
  peak: number;
}

/**
 * Added by month: twelve bars ending at the newest add's month, or null when
 * adds fall in fewer than 3 months. Months are read in UTC from the ISO
 * instant, so the server's and the browser's render agree.
 */
export function addedByMonth(
  entries: readonly InsightEntry[],
): AddedByMonth | null {
  const counts = new Map<number, number>();
  for (const entry of entries) {
    if (entry.addedAt === null) continue;
    const at = new Date(entry.addedAt);
    if (Number.isNaN(at.getTime())) continue;
    const key = at.getUTCFullYear() * 12 + at.getUTCMonth();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (counts.size < 3) return null;
  const last = Math.max(...Array.from(counts.keys()));
  const first = last - 11;
  const name = (key: number) => `${MONTHS[key % 12]} ${Math.floor(key / 12)}`;
  const months: MonthBar[] = [];
  for (let key = first; key <= last; key += 1) {
    months.push({ label: MONTHS[key % 12] ?? "", count: counts.get(key) ?? 0 });
  }
  let peak = 0;
  months.forEach((month, i) => {
    if (month.count > (months[peak]?.count ?? 0)) peak = i;
  });
  return { range: `${name(first)} – ${name(last)}`, months, peak };
}
