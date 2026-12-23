"use client";

import { DropZone } from "@/components/app/DropZone";
import { Camera, Home, ICON_STROKE } from "@/components/app/icons";
import { useOpenAdd } from "@/components/app/overlays/app-keys";
import { useNavigate } from "@/components/app/useNavigate";
import { PHOTO_ACCEPT } from "@/components/capture/batch/CaptureRun";
import { useStartCaptures } from "@/components/capture/batch/useCaptures";
import {
  useWhereCellarsRead,
  useWhereOf,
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

/** The board's lit heading (Home-desktop `home-drop`), whatever the drag counts. */
export const HOME_DROP_LABEL = "Drop to read the label";

/**
 * F-200 (V2-fid-32): the window-wide zone as the board draws it: the camera
 * glyph, "Drop to read the label", and "Into <cellar>" under its home glyph.
 * A drop starts reading the photos into `cellarId`, then opens Add, where
 * the run shows; without the shell's Add dialog, the cellar's own add page.
 */
export function HomeDropOverlay({
  cellarId,
  cellarName,
}: {
  cellarId: string;
  cellarName: string;
}) {
  const start = useStartCaptures();
  const openAdd = useOpenAdd();
  const navigate = useNavigate();
  return (
    <DropZone
      scope="window"
      accept={PHOTO_ACCEPT}
      glyph={Camera}
      label={HOME_DROP_LABEL}
      detail={
        <>
          <Home aria-hidden className="size-4" strokeWidth={ICON_STROKE} />
          {`Into ${cellarName}`}
        </>
      }
      onFiles={(files) => {
        start(files, cellarId);
        if (openAdd !== null) openAdd();
        else
          navigate.push(`/cellars/${encodeURIComponent(cellarId)}/items/add`);
      }}
    />
  );
}

/**
 * R-599: the zone while no cellar is known: the list hasn't answered or has
 * failed, or there is none to add to. Add takes the photos and holds them, or
 * says what it can do without a cellar.
 */
function HomeDropHeld({ detail }: { detail: string | null }) {
  const openAdd = useOpenAdd();
  if (openAdd === null) return null;
  return (
    <DropZone
      scope="window"
      accept={PHOTO_ACCEPT}
      glyph={Camera}
      label={HOME_DROP_LABEL}
      {...(detail === null ? {} : { detail })}
      onFiles={(files) => openAdd({ files })}
    />
  );
}

/**
 * Home-desktop `home-drop` (H5C-addb-3, MC-captures): from `lg`, a drag of
 * label photos anywhere over the window turns the content into addb's drop
 * zone, "Into <cellar>", and a drop starts reading them and opens Add. A
 * phone has no drag, so nothing is mounted there.
 */
export function HomeDrop() {
  const desktop = useMediaQuery(breakpointUp(HOME_DROP_FROM));
  const { cellars, failed } = useWhereCellarsRead();
  const where = useWhereOf(cellars);
  const pick = useWherePick();
  const into = shownDropCellar({ where, pick, cellars: cellars ?? [] });
  if (!desktop) return null;
  if (into === null) {
    return (
      <HomeDropHeld
        detail={
          failed
            ? "Couldn’t load your cellars"
            : cellars === null
              ? "Loading your cellars"
              : null
        }
      />
    );
  }
  return <HomeDropOverlay cellarId={into.id} cellarName={into.name} />;
}
