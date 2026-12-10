"use client";

import { DropZone } from "@/components/app/DropZone";
import { useOpenAdd } from "@/components/app/overlays/app-keys";
import { useNavigate } from "@/components/app/useNavigate";
import { PHOTO_ACCEPT } from "./CaptureRun";
import { useStartCaptures } from "./useCaptures";

/** "Drop 6 photos": the lit heading counts the drag. */
export const dropLabel = (count: number): string =>
  `Drop ${count} ${count === 1 ? "photo" : "photos"}`;

/**
 * MC-captures for Home-desktop `home-drop` (homea mounts it): a drag of
 * photos anywhere over the page lights the content column, and a drop
 * starts reading them into `cellarId` (FR-27: the home cellar), then opens
 * Add, where the run shows. Without the shell's Add dialog, the cellar's own
 * add page shows it.
 */
export function HomeDropZone({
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
      label={dropLabel}
      detail={`Into ${cellarName}`}
      onFiles={(files) => {
        start(files, cellarId);
        if (openAdd !== null) openAdd();
        else
          navigate.push(`/cellars/${encodeURIComponent(cellarId)}/items/add`);
      }}
    />
  );
}
