"use client";

import { HomeDropZone } from "@/components/capture/batch/HomeDropZone";
import {
  useWhere,
  useWhereCellars,
  useWherePick,
  type WhereCellar,
  type WherePick,
} from "@/components/capture/where";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { whereState } from "./where-pick";

/**
 * F-21: where the drop mounts, the breakpoint Home's two columns and its
 * "or drop a photo here" copy start at (`HomeLayout`).
 */
export const HOME_DROP_FROM = "lg";

/**
 * The cellar a photo dropped on Home goes into: the one you are at, else
 * your home cellar (FR-27), else none (you keep no cellar you may add to).
 */
export const dropCellar = (
  cellars: readonly WhereCellar[],
  cellarId: string | undefined,
): WhereCellar | null =>
  cellars.find((cellar) => cellar.id === cellarId) ??
  cellars.find((cellar) => cellar.home) ??
  null;

/**
 * F-20: the cellar Home's where-block shows ("You're at Home Cellar"), the
 * sheet's pick first, so the drop's "Into <cellar>" is the block's; at a
 * place, or nowhere known, your home cellar (FR-27).
 */
export const shownDropCellar = ({
  where,
  pick,
  cellars,
}: {
  where: {
    readonly cellarId?: string;
    readonly place?: { id: string; name: string };
  };
  pick: WherePick | undefined;
  cellars: readonly WhereCellar[];
}): WhereCellar | null => {
  const shown = whereState({ where, pick, cellars });
  return dropCellar(
    cellars,
    shown.kind === "cellar" ? shown.cellar.id : undefined,
  );
};

/**
 * Home-desktop `home-drop` (H5C-addb-3, MC-captures): from `lg`, a drag of
 * label photos anywhere over the window turns the content into addb's drop
 * zone, "Into <cellar>", and a drop starts reading them and opens Add. A
 * phone has no drag, so nothing is mounted there.
 */
export function HomeDrop() {
  const desktop = useMediaQuery(breakpointUp(HOME_DROP_FROM));
  const where = useWhere();
  const pick = useWherePick();
  const cellars = useWhereCellars();
  const into = shownDropCellar({ where, pick, cellars: cellars ?? [] });
  if (!desktop || into === null) return null;
  return <HomeDropZone cellarId={into.id} cellarName={into.name} />;
}
