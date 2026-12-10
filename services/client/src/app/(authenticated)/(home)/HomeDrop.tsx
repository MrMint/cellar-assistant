"use client";

import { HomeDropZone } from "@/components/capture/batch/HomeDropZone";
import {
  useWhere,
  useWhereCellars,
  type WhereCellar,
} from "@/components/capture/where";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";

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
 * Home-desktop `home-drop` (H5C-addb-3, MC-captures): from `md`, a drag of
 * label photos anywhere over the window turns the content into addb's drop
 * zone, "Into <cellar>", and a drop starts reading them and opens Add. A
 * phone has no drag, so nothing is mounted there.
 */
export function HomeDrop() {
  const desktop = useMediaQuery(breakpointUp("md"));
  const where = useWhere();
  const cellars = useWhereCellars();
  const into = dropCellar(cellars ?? [], where.cellarId);
  if (!desktop || into === null) return null;
  return <HomeDropZone cellarId={into.id} cellarName={into.name} />;
}
