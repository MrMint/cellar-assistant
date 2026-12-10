"use client";

import { useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import {
  ChevronLeft,
  Close,
  Directions,
  ICON_STROKE,
  Ranked,
  Share,
} from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { Kbd } from "@/components/app/overlays/Kbd";
import { bandName } from "@/components/app/parts/Rank";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useTierListActions } from "../../tier-list/actions";
import { categoryWords, distanceWords } from "../core/map-places";
import type { PlaceRank } from "../core/place-ranks";
import type { PlaceResult } from "../types";
import {
  type PlanListActions,
  planDirectionsHref,
  planLegs,
  planStops,
  savePlanAsList,
} from "./plan";

/** "#10 Outstanding · Cocktail bar" (Map-desktop `plan`). */
export function stopMeta(
  place: PlaceResult,
  rank: Pick<PlaceRank, "rank" | "band"> | null | undefined,
): string {
  const ranked = rank
    ? [`#${rank.rank}`, rank.band ? bandName(rank.band) : null]
        .filter((part): part is string => part !== null)
        .join(" ")
    : null;
  return [ranked, categoryWords(place.primary_category)]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

/** The two writes Save as list makes, from the lists' own actions. */
function usePlanListActions(): PlanListActions {
  const { addTierListAction, addItemsToTierListAction } = useTierListActions();
  return {
    createList: async (name, privacy, listType) => {
      const result = await addTierListAction(
        name,
        undefined,
        privacy,
        listType,
      );
      return result.success
        ? { success: true, tierListId: result.tierListId }
        : { success: false, error: result.error ?? "The list wasn't made." };
    },
    addItems: async (listId, picks) => {
      const result = await addItemsToTierListAction(listId, picks);
      return result.success
        ? { success: true }
        : { success: false, error: result.error };
    },
  };
}

export type PlanPanelProps = {
  /** The picks, in pick order. */
  stops: readonly PlaceResult[];
  ranks: ReadonlyMap<string, PlaceRank>;
  /** Takes a stop off the plan (it is unpicked). */
  onRemove: (id: string) => void;
  /** Back: the panel's list again, the picks kept. */
  onClose: () => void;
  className?: string;
};

/**
 * Map-desktop `plan` (Advanced 2b; DSB-25/26, L28): the Plan panel in the
 * map panel's place. The stops in pick order with the straight distance of
 * each leg and in all, each removable; "⌘ Click a place to add it";
 * Directions (the one solid) hands the stops to a maps app; Share sends that
 * link; Save as list makes a new list of the stops. A plan is not saved as
 * its own thing (DSB-26): it lasts as long as the picks.
 */
export function PlanPanel({
  stops: picked,
  ranks,
  onRemove,
  onClose,
  className,
}: PlanPanelProps) {
  const stops = planStops(picked);
  const { legs, total } = planLegs(stops);
  const directions = planDirectionsHref(stops);
  const actions = usePlanListActions();
  const [saving, setSaving] = useState(false);

  const share = async () => {
    if (directions === null) return;
    feedback("press");
    const title = stops.map((stop) => stop.name).join(" → ");
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url: directions });
        return;
      } catch {
        // Dismissed, or refused: the link goes to the clipboard instead.
      }
    }
    try {
      await navigator.clipboard.writeText(directions);
      notify("Link copied");
    } catch {
      notify("Couldn't copy the link", { tone: "error" });
    }
  };

  const save = async () => {
    if (saving) return;
    feedback("primary");
    setSaving(true);
    const result = await savePlanAsList(stops, actions);
    setSaving(false);
    if (result.ok) notify(`Saved as “${result.name}”`);
    else notify(result.error, { tone: "error" });
  };

  return (
    <aside
      data-slot="map-plan"
      aria-label="Plan"
      className={cn(
        "flex h-full w-100 shrink-0 flex-col overflow-y-auto border-edge border-r bg-background",
        className,
      )}
    >
      <header className="flex items-center gap-1 px-4 pt-3 pb-3">
        <IconButton
          aria-label="Back to the places"
          className="-ml-2"
          onClick={onClose}
        >
          <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
        </IconButton>
        <h2 className="t-title m-0 flex-1 font-light text-ink">Plan</h2>
      </header>
      <div className="flex flex-col gap-4 px-4 pb-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="t-head m-0 font-light text-ink">
            Stops <span className="tabular text-ink-2">{stops.length}</span>
          </h3>
          {legs.length > 0 && (
            <span className="t-cap tabular text-ink-2">
              {distanceWords(total)} in all
            </span>
          )}
        </div>
        <ol aria-label="Stops" className="m-0 flex list-none flex-col p-0">
          {stops.map((stop, i) => {
            const leg = legs[i];
            return (
              <li key={stop.id} className="flex flex-col">
                <div className="flex min-h-14 items-center gap-3">
                  <span
                    aria-hidden
                    className="t-body tabular flex size-10 shrink-0 items-center justify-center rounded-full bg-ink font-semibold text-background"
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="t-body m-0 truncate text-ink">
                      <span className="sr-only">Stop {i + 1}: </span>
                      {stop.name}
                    </p>
                    <p className="t-cap m-0 truncate text-ink-2">
                      {stopMeta(stop, ranks.get(stop.id))}
                    </p>
                  </div>
                  <IconButton
                    aria-label={`Remove ${stop.name}`}
                    onClick={() => {
                      feedback("press");
                      onRemove(stop.id);
                    }}
                  >
                    <Close aria-hidden strokeWidth={ICON_STROKE} />
                  </IconButton>
                </div>
                {leg !== undefined && (
                  <div className="flex min-h-10 items-center gap-3">
                    <span
                      aria-hidden
                      className="mx-5 h-8 w-0 border-edge-2 border-l-2 border-dashed"
                    />
                    <span className="t-cap tabular ml-3 text-ink-2">
                      <span className="sr-only">Then </span>
                      {distanceWords(leg)}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <p className="t-cap m-0 flex items-center gap-2 text-ink-2">
          <Kbd keys="⌘" />
          Click a place to add it
        </p>
        <div className="flex flex-col gap-2">
          {directions !== null ? (
            <Button asChild size="lg">
              <a
                href={directions}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => feedback("primary")}
              >
                <Directions aria-hidden strokeWidth={ICON_STROKE} />
                Directions
              </a>
            </Button>
          ) : (
            <Button size="lg" disabled>
              <Directions aria-hidden strokeWidth={ICON_STROKE} />
              Directions
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="lg"
              disabled={directions === null}
              onClick={() => void share()}
            >
              <Share aria-hidden strokeWidth={ICON_STROKE} />
              Share
            </Button>
            <Button
              variant="outline"
              size="lg"
              disabled={stops.length === 0 || saving}
              aria-busy={saving || undefined}
              onClick={() => void save()}
            >
              <Ranked aria-hidden strokeWidth={ICON_STROKE} />
              {saving ? "Saving" : "Save as list"}
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}
