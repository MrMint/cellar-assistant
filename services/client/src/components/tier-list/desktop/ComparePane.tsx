"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { IconButton } from "@/components/app/IconButton";
import { Close, ICON_STROKE, Swap } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { type Band, RankChip } from "@/components/app/parts/Rank";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { entryNoun } from "../constants";
import { HEAD } from "../insights/InsightsSections";
import { type CompareItem, compareFacts } from "./panels";

export type CompareEntry = {
  /** The row, with Added / Your note / Also on when the page has them (F-103). */
  item: CompareItem;
  /** Its rank on the list as shown (FR-26). */
  rank: number;
};

export type ComparePaneProps = {
  /** The two picked rows, in the order they were picked. */
  a: CompareEntry;
  b: CompareEntry;
  listType: string;
  onClose: () => void;
  /**
   * Swap them (Q-45): the owner's, and only while the order is the list's
   * own (By rank, no filter). Absent, the button is not drawn. The page
   * sends `swapCalls` (panels.ts) for the two ids.
   */
  onSwap?: () => void;
  /** A swap is saving: Swap them waits. */
  swapping?: boolean;
  className?: string;
};

/**
 * O-10 / Q-45, Lists-desktop `compare`: two picked rows side by side in the
 * 440 pane frame, under the header, with the list narrowed beside it. The
 * header reads Compare, then Swap them and close; each column leads with
 * its rank tile and name, then a row per fact, then Open page. Esc closes it
 * when it is the top layer, and focus goes back to where it was.
 *
 * F-103 / FR-8: the head is `DesktopPane`'s slim head (no photo): the
 * title, Swap them, then a 44 outlined Close, each control with a 3:1
 * outline. It is drawn here rather than through `DesktopPane` because the
 * pane swaps in beside the list in place of Insights (no slide-in: the
 * frame's entrance would replay on every pick change).
 */
export function ComparePane({
  a,
  b,
  listType,
  onClose,
  onSwap,
  swapping = false,
  className,
}: ComparePaneProps) {
  useOverlayLayer(true, onClose, { escape: true });
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);
  useEffect(
    () => () => {
      const element = opener.current;
      if (element?.isConnected) element.focus({ preventScroll: true });
    },
    [],
  );

  const facts = compareFacts(a.item, b.item, listType, new Date());
  const columns = [a, b];

  return (
    <section
      aria-label={`Compare 2 ${entryNoun(listType, 2)}`}
      data-slot="compare-pane"
      className={cn(
        "flex h-full w-110 shrink-0 flex-col overflow-y-auto border-l border-hair bg-surface-1 text-ink",
        className,
      )}
    >
      <div
        data-slot="pane-head"
        className="flex h-17 shrink-0 items-center gap-1 border-b border-hair pr-3.5 pl-6"
      >
        <span className="t-head min-w-0 flex-1 truncate text-ink-2">
          Compare
        </span>
        {onSwap !== undefined && (
          <Button variant="outline" disabled={swapping} onClick={onSwap}>
            <Swap aria-hidden strokeWidth={ICON_STROKE} />
            Swap them
          </Button>
        )}
        <IconButton
          variant="outline"
          aria-label="Close compare"
          aria-keyshortcuts="Escape"
          className="text-ink-2"
          onClick={onClose}
        >
          <Close aria-hidden />
        </IconButton>
      </div>
      <div className="flex flex-col p-5">
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-22" />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <td />
              {columns.map(({ item, rank }) => (
                <th
                  key={item.id}
                  scope="col"
                  className="pb-2.5 pl-3 text-left align-top font-normal"
                >
                  <span className="flex flex-col gap-2">
                    {item.band >= 1 && item.band <= 5 ? (
                      <RankChip
                        rank={rank}
                        band={item.band as Band}
                        className="self-start"
                      />
                    ) : (
                      <span className="t-cap tabular text-ink-3">#{rank}</span>
                    )}
                    <span className={cn(HEAD, "line-clamp-2 text-ink")}>
                      {item.name}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {facts.map((fact) => (
              <tr key={fact.label} className="border-t border-hair">
                <th
                  scope="row"
                  className="t-cap py-2.5 text-left align-top font-normal text-ink-2"
                >
                  {fact.label}
                </th>
                <td className="t-cap py-2.5 pl-3 align-top">{fact.a}</td>
                <td className="t-cap py-2.5 pl-3 align-top">{fact.b}</td>
              </tr>
            ))}
            <tr className="border-t border-hair">
              <td />
              {columns.map(({ item }) => (
                <td key={item.id} className="pt-2.5 pl-3">
                  <Button asChild variant="ghost" size="sm">
                    <Link href={item.href} aria-label={`Open ${item.name}`}>
                      Open page
                    </Link>
                  </Button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
