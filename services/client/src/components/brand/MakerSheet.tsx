"use client";

import { useState } from "react";
import { useQuery } from "urql";
import { Add, Check, ICON_STROKE, Unlink } from "@/components/app/icons";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { SearchField } from "@/components/shell/SearchField";
import { Spinner } from "@/components/ui/spinner";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  BRAND_SEARCH_PAGE_SIZE,
  BRANDS_PAGE_SIZE,
  BrandListCardFragment,
  BrandsListQuery,
  BrandsSearchQuery,
} from "./queries";

export type MakerOption = { readonly id: string; readonly name: string };

/**
 * The options in the board's order (Cellars-Shelves `maker`): the item's
 * maker first, then the rest as the index orders them. A search lists its
 * matches as they come, the current maker wherever it falls.
 */
export const makerOptions = (
  found: readonly MakerOption[],
  selected: MakerOption | null,
  searching: boolean,
): MakerOption[] => {
  if (searching || selected === null) return [...found];
  return [selected, ...found.filter((option) => option.id !== selected.id)];
};

/**
 * Whether the search offers "Add “<query>”" (CEL-55): a query no option
 * names exactly (case and spacing aside).
 */
export const offersNewMaker = (
  term: string,
  options: readonly MakerOption[],
): boolean => {
  const wanted = term.trim().toLowerCase();
  return (
    wanted !== "" &&
    !options.some((option) => option.name.trim().toLowerCase() === wanted)
  );
};

const rowClass =
  "flex min-h-13 w-full min-w-0 items-center gap-3 rounded-md px-3 text-left outline-none active:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink disabled:opacity-40";

/** The radio: an `edge-2` ring, or the solid teal disc with a check. */
function Radio({ on }: { on: boolean }) {
  return on ? (
    <span
      aria-hidden
      data-slot="maker-radio"
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-act text-on-act"
    >
      <Check className="size-4" strokeWidth={2.5} />
    </span>
  ) : (
    <span
      aria-hidden
      data-slot="maker-radio"
      className="size-6 shrink-0 rounded-full border-2 border-ink-3"
    />
  );
}

/**
 * CEL-53 / CEL-55 / L3-12: the maker picker as one sheet. "Search or add a
 * maker" over a panel holding a radio listbox: "No maker", the item's maker
 * (selected), then every other maker. Tapping an option sets the item's maker
 * (Doors: "Maker option · sets the item's maker · radio"); the change is
 * reversible, so the toast offers Undo instead of a Save step asking first.
 * A query no maker matches offers "Add “<query>”", which makes it.
 *
 * `onPick` gets the chosen maker's name, `""` for "No maker", and the option
 * picked (`null` for "No maker" or a new one). The sheet only
 * reports the choice; the caller writes it (`useBrandChange`).
 */
export function MakerSheet({
  open,
  onOpenChange,
  itemName,
  selected,
  pending,
  error,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemName: string;
  /** The item's maker now, or `null` when it has none. */
  selected: MakerOption | null;
  /** The name being written (`""` for none), while the write runs. */
  pending: string | null;
  error: string | null;
  onPick: (name: string, option: MakerOption | null) => void;
}) {
  const [term, setTerm] = useState("");
  const searching = term !== "";
  const [list] = useQuery({
    query: BrandsListQuery,
    variables: { first: BRANDS_PAGE_SIZE, after: null },
    pause: !open || searching,
  });
  const [search] = useQuery({
    query: BrandsSearchQuery,
    variables: {
      term,
      limit: BRAND_SEARCH_PAGE_SIZE,
      first: BRAND_SEARCH_PAGE_SIZE,
      after: null,
    },
    pause: !open || !searching,
  });

  const listed = unwrapResult(list.data?.brands, "BrandConnection");
  const matched = unwrapResult(
    search.data?.brandSearch,
    "BrandSearchConnection",
  );
  const found: MakerOption[] = searching
    ? matched.ok
      ? matched.data.edges.map(({ node }) => {
          const brand = readFragment(BrandListCardFragment, node.brand);
          return { id: brand.id, name: brand.name };
        })
      : []
    : listed.ok
      ? listed.data.edges.map(({ node }) => {
          const brand = readFragment(BrandListCardFragment, node);
          return { id: brand.id, name: brand.name };
        })
      : [];
  const options = makerOptions(found, selected, searching);
  const fetching = searching ? search.fetching : list.fetching;
  const offerNew = searching && !fetching && offersNewMaker(term, options);
  const busy = pending !== null;

  const pick = (name: string, option: MakerOption | null = null) => {
    if (busy) return;
    feedback("tick");
    onPick(name, option);
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title="Maker"
      description={itemName}
    >
      <div className="flex flex-col gap-3 pb-2">
        <SearchField
          placeholder="Search or add a maker"
          aria-label="Search or add a maker"
          debounceTimeout={300}
          onDebounced={(value) => setTerm(value.trim())}
          searching={fetching}
        />
        <div className="flex flex-col rounded-lg bg-card p-2">
          <div
            role="listbox"
            aria-label="Makers"
            aria-busy={busy || undefined}
            className="flex flex-col divide-y divide-line"
          >
            {!searching && (
              <button
                type="button"
                role="option"
                aria-selected={selected === null}
                disabled={busy}
                className={rowClass}
                onClick={() => pick("")}
              >
                <Unlink
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 shrink-0 text-ink-2"
                />
                <span className="t-body min-w-0 flex-1 text-ink">No maker</span>
                {pending === "" ? (
                  <Spinner aria-hidden className="size-5" />
                ) : (
                  <Radio on={selected === null} />
                )}
              </button>
            )}
            {options.map((option) => {
              const on = option.id === selected?.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  disabled={busy}
                  className={rowClass}
                  onClick={() => pick(option.name, option)}
                >
                  <span
                    className={cn(
                      "t-body min-w-0 flex-1 truncate text-ink",
                      on && "font-medium",
                    )}
                  >
                    {option.name}
                  </span>
                  {pending === option.name ? (
                    <Spinner aria-hidden className="size-5" />
                  ) : (
                    <Radio on={on} />
                  )}
                </button>
              );
            })}
          </div>
          {offerNew && (
            <button
              type="button"
              disabled={busy}
              className={rowClass}
              onClick={() => pick(term)}
            >
              {pending === term ? (
                <Spinner aria-hidden className="size-5" />
              ) : (
                <Add
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 shrink-0 text-act-ink"
                />
              )}
              <span className="t-body min-w-0 flex-1 text-ink">
                Add “{term}”
              </span>
            </button>
          )}
          {searching && !fetching && options.length === 0 && !offerNew && (
            <p className="t-body m-0 px-3 py-3 text-ink-2">No maker matches</p>
          )}
        </div>
        {error !== null && (
          <p role="alert" className="t-cap m-0 text-destructive">
            {error}
          </p>
        )}
      </div>
    </ResponsiveDialog>
  );
}
