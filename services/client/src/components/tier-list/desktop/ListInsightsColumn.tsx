"use client";

import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { HEAD } from "../insights/InsightsSections";
import { TierListInsightsPanel } from "../insights/TierListInsightsPanel";

/** Skeleton line widths: the board's loading column. */
const SKELETON_WIDTHS = ["w-[72%]", "w-[56%]", "w-[88%]", "w-[48%]", "w-[64%]"];

export type ListInsightsColumnProps = {
  /**
   * The panel's own props. Null while the list loads: the column holds its
   * place with the board's skeleton (Lists-desktop `loading`).
   */
  panel: ComponentProps<typeof TierListInsightsPanel> | null;
  /** Hide (I): the list widens; the page remembers the choice. */
  onHide?: () => void;
  className?: string;
};

/**
 * DSB-54's right column (Lists-desktop `ranked`): Insights in the 360 side
 * column beside the ranked rows, with Hide (I). The body is the Insights
 * tab's own panel (`TierListInsightsPanel`): the AI read with Shape, then
 * Standouts, Try this next and the kinds; under 3 entries its meter. The
 * Filter panel and the 440 panes take this column's place; the page swaps
 * them.
 */
export function ListInsightsColumn({
  panel,
  onHide,
  className,
}: ListInsightsColumnProps) {
  return (
    <aside
      aria-label="Insights"
      data-slot="list-insights-column"
      className={cn("flex w-90 shrink-0 flex-col", className)}
    >
      <div className="flex h-17 shrink-0 items-center gap-2">
        <h2 className={cn(HEAD, "m-0 flex-1 text-ink")}>Insights</h2>
        {onHide !== undefined && panel !== null && (
          <Button
            variant="ghost"
            size="sm"
            aria-keyshortcuts="I"
            onClick={onHide}
          >
            Hide
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-6">
        {panel === null ? (
          <div
            role="status"
            aria-label="Loading insights"
            className="flex flex-col gap-5"
          >
            <div className="flex flex-col gap-2.5 rounded-lg bg-card p-4">
              <Skeleton className="h-2.5 w-2/5" />
              <Skeleton className="h-4.5 w-4/5" />
              <Skeleton className="h-2.5 w-full" />
              <Skeleton className="h-2.5 w-2/3" />
            </div>
            <div className="flex flex-col gap-3.5 rounded-lg bg-card p-4">
              {SKELETON_WIDTHS.map((width) => (
                <Skeleton key={width} className={cn("h-3", width)} />
              ))}
            </div>
          </div>
        ) : (
          <TierListInsightsPanel {...panel} layout="column" />
        )}
      </div>
    </aside>
  );
}
