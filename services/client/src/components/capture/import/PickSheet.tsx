"use client";

import { useState } from "react";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import type { SortedRow } from "./sort";
import { needsStyle, type StyleLists, styleWord } from "./style";

/** The board's order (Finish-many `kind-pick`). */
const KINDS: readonly ApiItemType[] = [
  "WINE",
  "BEER",
  "SPIRIT",
  "COFFEE",
  "SAKE",
  "TEA",
];

/** The oldest year on offer. */
const OLDEST = 1900;

const drinks = (n: number) => `${n} ${n === 1 ? "drink" : "drinks"}`;

/** "Kind for 3 drinks", or the one drink's name. */
const forWhat = (what: string, rows: readonly SortedRow[]): string => {
  const [only] = rows;
  return rows.length === 1 && only !== undefined && only.row.name !== ""
    ? `${what} for ${only.row.name}`
    : `${what} for ${drinks(rows.length)}`;
};

const cell =
  "flex min-h-21 flex-col items-center justify-center gap-1.5 rounded-lg border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100";

export type PickKind = (type: ApiItemType, style: string | null) => void;

/**
 * `kind-pick`: a kind for the rows that have none. Wine and Spirit can't go in
 * without their style, so the same sheet asks for that next.
 */
function KindStep({
  rows,
  lists,
  onPick,
}: {
  rows: readonly SortedRow[];
  lists: StyleLists;
  onPick: PickKind;
}) {
  // Every row's kind is known and the same: only its style is missing.
  const [first] = rows;
  const known =
    first !== undefined &&
    rows.every(({ itemType }) => itemType === first.itemType)
      ? first.itemType
      : null;
  const [type, setType] = useState<ApiItemType | null>(known);
  // Rows of several known kinds: each is answered for its own rows.
  const kinds = rows.every(({ itemType }) => itemType !== null)
    ? KINDS.filter((kind) => rows.some(({ itemType }) => itemType === kind))
    : KINDS;
  if (type !== null) {
    return (
      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="t-head pb-3 text-ink">
          Which {itemTypeLabel(type).toLowerCase()}?
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {lists[type].map((style) => (
            <Button
              key={style}
              variant="outline"
              className="h-auto min-h-11 whitespace-normal py-2"
              onClick={() => {
                feedback("press");
                onPick(type, style);
              }}
            >
              {styleWord(type, style)}
            </Button>
          ))}
        </div>
        {known === null && (
          <Button variant="outline" onClick={() => setType(null)}>
            Back to kinds
          </Button>
        )}
      </fieldset>
    );
  }
  return (
    <fieldset className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0">
      <legend className="sr-only">Kind</legend>
      {kinds.map((kind) => (
        <button
          key={kind}
          type="button"
          className={cell}
          onClick={() => {
            feedback("press");
            if (needsStyle(kind)) setType(kind);
            else onPick(kind, null);
          }}
        >
          <TypeGlyph type={kind} className="size-6 text-glyph" />
          <span className="t-head">{itemTypeLabel(kind)}</span>
        </button>
      ))}
    </fieldset>
  );
}

function YearStep({ onPick }: { onPick: (vintage: number | null) => void }) {
  const newest = new Date().getFullYear();
  const pick = (vintage: number | null) => {
    feedback("press");
    onPick(vintage);
  };
  return (
    <div className="flex flex-col gap-3">
      <Button variant="outline" onClick={() => pick(null)}>
        No vintage
      </Button>
      <div className="grid grid-cols-4 gap-2 max-[359px]:grid-cols-3">
        {Array.from({ length: newest - OLDEST + 1 }, (_, i) => newest - i).map(
          (year) => (
            <Button
              key={year}
              variant="outline"
              className="tabular"
              onClick={() => pick(year)}
            >
              {year}
            </Button>
          ),
        )}
      </div>
    </div>
  );
}

/** What is being answered, and for which rows. */
export type Asking = {
  what: "kind" | "style" | "year";
  rows: readonly SortedRow[];
};

const ASKED = { kind: "Kind", style: "Style", year: "Year" } as const;

export function PickSheet({
  asking,
  lists,
  onKind,
  onYear,
  onClose,
}: {
  asking: Asking | null;
  lists: StyleLists;
  onKind: PickKind;
  onYear: (vintage: number | null) => void;
  onClose: () => void;
}) {
  // What it said stays while it closes.
  const [shown, setShown] = useState(asking);
  if (asking !== null && asking !== shown) setShown(asking);
  return (
    <ResponsiveDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={shown === null ? "Kind" : forWhat(ASKED[shown.what], shown.rows)}
    >
      <div className="pb-2">
        {(shown?.what === "kind" || shown?.what === "style") && (
          <KindStep
            key={shown.rows.map(({ row }) => row.rowIndex).join()}
            rows={shown.rows}
            lists={lists}
            onPick={onKind}
          />
        )}
        {shown?.what === "year" && <YearStep onPick={onYear} />}
      </div>
    </ResponsiveDialog>
  );
}
