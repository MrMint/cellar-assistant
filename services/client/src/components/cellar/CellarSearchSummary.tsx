/**
 * The line above a cellar search's results (X04): how many bottles the
 * search kept — bottles, not cards (D13: a ×3 card is three) — and, when the
 * phrase could not be embedded, that the list is name matches only. A short
 * list must not pass for a complete one.
 */
export type CellarSearchMeaning = "NOT_ASKED" | "USED" | "UNAVAILABLE";

export const cellarSearchSummaryText = ({
  search,
  bottleCount,
  meaning,
}: {
  search: string;
  bottleCount: number;
  meaning: CellarSearchMeaning;
}): { count: string | null; note: string | null } => ({
  count:
    bottleCount === 0
      ? null
      : `${bottleCount} ${bottleCount === 1 ? "bottle matches" : "bottles match"} “${search}”`,
  note:
    meaning === "UNAVAILABLE"
      ? "Matching names only: searching by taste isn't available right now."
      : null,
});

/**
 * Search elsewhere (CEL-40; Cellars-Shelves `elsewhere`): the hits from your
 * other cellars, one group per cellar in the order they came, headed
 * "In <cellar>" with how many bottles it holds that match.
 */
export type ElsewhereGroup<T> = {
  cellarId: string;
  title: string;
  /** Bottles, not cards: a ×3 card is three (D13). */
  count: number;
  hits: T[];
};

export const elsewhereGroups = <
  T extends { cellar: { id: string; name: string }; count: number },
>(
  hits: readonly T[],
): ElsewhereGroup<T>[] => {
  const groups = new Map<string, ElsewhereGroup<T>>();
  for (const hit of hits) {
    const group = groups.get(hit.cellar.id) ?? {
      cellarId: hit.cellar.id,
      title: `In ${hit.cellar.name}`,
      count: 0,
      hits: [],
    };
    group.count += hit.count;
    group.hits.push(hit);
    groups.set(hit.cellar.id, group);
  }
  return Array.from(groups.values());
};

/**
 * An elsewhere row's meta (Cellars-Shelves item rows, L1-01): your rating
 * leads as "4.5 ★" (unrated says nothing), then what the card says of the
 * bottle, then ×N for a group.
 */
export const elsewhereMeta = ({
  subtitle,
  count,
}: {
  subtitle?: string;
  count: number;
}): string =>
  [subtitle, count > 1 ? `×${count}` : undefined]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");

export function CellarSearchSummary(props: {
  search: string;
  bottleCount: number;
  meaning: CellarSearchMeaning;
}) {
  const { count, note } = cellarSearchSummaryText(props);
  if (count === null && note === null) return null;
  return (
    <div data-slot="cellar-search-summary" className="flex flex-col gap-0.5">
      {count !== null && (
        <p role="status" className="t-body text-ink-2">
          {count}
        </p>
      )}
      {note !== null && <p className="t-cap">{note}</p>}
    </div>
  );
}
