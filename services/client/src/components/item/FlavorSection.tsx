"use client";

/**
 * "Flavor" on the item page (decisions build, part J; board Cellars-Flavour):
 * what the model reads the drink as, axis by axis, in the lexicon's order.
 *
 * A reading, not a list of controls: a tonal card of 32 px rows with no
 * hairlines and no press state. Each row is the axis, a four-cell meter
 * (level k lights k cells, so level 0 lights none) and the level's word,
 * which is the reading; the meter only repeats it. An axis the model was not
 * sure of keeps its row, with a dashed line and "Not known", so every item of
 * a type has the same shape.
 *
 * Its own query (L44): the page query is not touched and does not wait for
 * it. Nothing is drawn without a profile, on a failed read, or with the
 * `flavourProfiles` capability off — a missing estimate is not news on an
 * item page. While the read is out, each row keeps its label (the lexicon
 * knows them) over one skeleton bar, and the head says "Reading flavor".
 */
import { useEffect, useState } from "react";
import { useQuery } from "urql";
import { AI, ICON_STROKE } from "@/components/app/icons";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  axesOf,
  type ItemFlavourRow,
  itemFlavourRows,
} from "@/components/taste/flavour-lines";
import { ItemFlavourQuery } from "@/components/taste/queries";
import { Skeleton } from "@/components/ui/skeleton";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { cn } from "@/lib/utils";

/** The board's section head (t-sec): 20/24, weight 300. */
const SECTION_TITLE = "t-quote font-light leading-6 text-ink";

export type FlavorState =
  | { readonly kind: "loading" }
  | { readonly kind: "rows"; readonly rows: readonly ItemFlavourRow[] };

export function FlavorSection({
  item,
}: {
  item: { readonly itemId: string; readonly type: ApiItemType };
}) {
  // Nothing before mount: no urql on a static render (as SeenAtSection).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const offered = isOffered(useAiCapabilities(), "flavourProfiles");
  if (!mounted || !offered) return null;
  return <FlavorRead itemId={item.itemId} type={item.type} />;
}

function FlavorRead({ itemId, type }: { itemId: string; type: ApiItemType }) {
  const [{ data, fetching, error }] = useQuery({
    query: ItemFlavourQuery,
    variables: { id: itemId, type },
  });
  if (data === undefined) {
    return fetching && error === undefined ? (
      <FlavorPanel type={type} state={{ kind: "loading" }} />
    ) : null;
  }
  const read =
    data.item?.__typename === "QueryItemSuccess"
      ? data.item.data.flavourProfile
      : null;
  const rows = itemFlavourRows(
    type,
    read === null ? null : read.axes.edges.map((edge) => edge.node),
  );
  if (rows === null) return null;
  return <FlavorPanel type={type} state={{ kind: "rows", rows }} />;
}

/** The section as drawn; `FlavorSection` decides which state. */
export function FlavorPanel({
  type,
  state,
}: {
  type: ApiItemType;
  state: FlavorState;
}) {
  const loading = state.kind === "loading";
  return (
    <section
      data-slot="flavor"
      aria-labelledby="flavor-title"
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="flavor-title" className={SECTION_TITLE}>
          Flavor
        </h2>
        <span
          className="t-cap flex items-center gap-1 whitespace-nowrap text-ink-2"
          aria-live={loading ? "polite" : undefined}
        >
          <AI aria-hidden strokeWidth={ICON_STROKE} className="size-3.5" />
          {loading ? "Reading flavor" : "AI estimate"}
        </span>
      </div>
      <ul
        aria-busy={loading}
        className="m-0 flex list-none flex-col rounded-md bg-card px-4 py-3"
      >
        {state.kind === "loading"
          ? axesOf(type).map((axis) => (
              <li key={axis.id} aria-label={axis.label} className={ROW}>
                <span className="t-head font-normal text-ink">
                  {axis.label}
                </span>
                <Skeleton
                  aria-hidden
                  data-slot="flavor-skeleton"
                  className="col-span-2 h-2.5 rounded-xs"
                />
              </li>
            ))
          : state.rows.map((row) => <Row key={row.axis} row={row} />)}
      </ul>
    </section>
  );
}

const ROW =
  "grid min-h-8 grid-cols-[96px_64px_minmax(0,1fr)] items-center gap-x-2.5 py-1";

function Row({ row }: { row: ItemFlavourRow }) {
  if (row.kind === "unknown") {
    return (
      <li
        aria-label={`${row.label}: not known`}
        data-known="false"
        className={ROW}
      >
        <span className="t-head font-normal text-ink">{row.label}</span>
        <span aria-hidden className="flex h-2 items-center">
          <span className="block w-full border-dash border-t-2 border-dashed" />
        </span>
        <span className="t-cap text-right text-ink-3">Not known</span>
      </li>
    );
  }
  return (
    <li
      aria-label={`${row.label}: ${row.word}`}
      data-known="true"
      className={ROW}
    >
      <span className="t-head font-normal text-ink">{row.label}</span>
      <span aria-hidden className="flex h-2 gap-[3px]">
        {[0, 1, 2, 3].map((k) => (
          <span
            key={k}
            data-lit={k < row.lit || undefined}
            className={cn(
              "block h-2 flex-1 rounded-[2px]",
              k < row.lit ? "bg-ink-2" : "border border-glyph",
            )}
          />
        ))}
      </span>
      <span className="t-cap text-right text-ink-2">{row.word}</span>
    </li>
  );
}
