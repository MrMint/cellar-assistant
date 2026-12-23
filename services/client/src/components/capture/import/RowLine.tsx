import type { ReactNode } from "react";
import { Document } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { containerCountLabel } from "@/components/drink-log/type-words";
import { styleWord } from "./style";

/** "6 bottles · 2019 · Red · Château Test": what a row says of its drink. */
export const rowFacts = ({
  itemType,
  quantity,
  vintage,
  noVintage = false,
  style,
  maker,
}: {
  itemType: ApiItemType | null;
  quantity: number;
  vintage: number | null | undefined;
  noVintage?: boolean;
  style: string | null | undefined;
  maker: string | null | undefined;
}): string[] =>
  [
    containerCountLabel(itemType ?? "", quantity),
    vintage == null ? (noVintage ? "No vintage" : null) : String(vintage),
    itemType !== null && style != null ? styleWord(itemType, style) : null,
    maker == null || maker === "" ? null : maker,
  ].filter((fact) => fact !== null);

/** One row of a file on a phone, and of a running import anywhere. */
export function RowLine({
  itemType,
  name,
  facts,
  strong = [],
  side,
}: {
  itemType: ApiItemType | null;
  name: string;
  facts: readonly string[];
  /** On a line of its own and bold: what to look at. */
  strong?: readonly string[];
  /** At the end: "New", or a button. */
  side?: ReactNode;
}) {
  return (
    <div className="flex min-h-15 items-center gap-3 py-2">
      <span
        aria-hidden
        className="flex size-11 shrink-0 items-center justify-center rounded-sm bg-raised"
      >
        {itemType === null ? (
          <Document className="size-6 text-glyph" />
        ) : (
          <TypeGlyph type={itemType} className="size-6 text-glyph" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-body line-clamp-2 wrap-break-word text-ink">
          {name}
        </span>
        <span className="t-cap tabular wrap-break-word text-ink-2">
          {facts.join(" · ")}
        </span>
        {strong.length > 0 && (
          <b className="t-cap tabular font-semibold wrap-break-word text-ink">
            {strong.join(" · ")}
          </b>
        )}
      </span>
      {side !== undefined && (
        <span className="t-cap shrink-0 text-ink-2">{side}</span>
      )}
    </div>
  );
}
