"use client";

import Image from "next/image";
import { DesktopPane } from "@/components/app/overlays/DesktopPane";
import { usePhoto } from "@/components/app/parts/Photo";
import {
  ItemPane,
  ItemPaneMenu,
  useItemPaneSource,
} from "@/components/item/ItemPane";
import { getNextPlaceholder } from "@/utilities";
import { BottlePlate } from "./ListTile";
import type { ListBottle } from "./model";

/**
 * A bottle's photo in the pane's head and the quick look: all of it, never
 * cropped (V1-25), or its plate when there is none or it does not load.
 */
export function BottlePhoto({
  bottle,
  sizes,
}: {
  bottle: ListBottle;
  sizes: string;
}) {
  const photo = usePhoto(bottle.photoUrl);
  if (photo.url === null) return <BottlePlate bottle={bottle} />;
  return (
    <Image
      src={photo.url}
      alt=""
      fill
      sizes={sizes}
      placeholder={getNextPlaceholder(bottle.photoPlaceholder)}
      className="object-contain"
      onError={photo.onError}
    />
  );
}

/**
 * The desktop pane for one bottle (MC-panes). It reads the item itself and
 * hands the read to both the pane's body and its glass `⋯` (H-115).
 */
export function BottlePane({
  bottle,
  cellarId,
  open,
  onClose,
  onPrevious,
  onNext,
  onExpand,
  position,
  pageHref,
}: {
  bottle: ListBottle;
  cellarId: string;
  open: boolean;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onExpand: () => void;
  /** F-256: "n of m" in the head, the bottle's place on the shelf. */
  position?: string;
  /** F-256: the bottle's page, for the body's "Open the page" row. */
  pageHref?: string;
}) {
  const source = useItemPaneSource(bottle.itemId, bottle.type);
  return (
    <DesktopPane
      open={open}
      onClose={onClose}
      title={bottle.name}
      photo={<BottlePhoto bottle={bottle} sizes="440px" />}
      onPrevious={onPrevious}
      onNext={onNext}
      onExpand={onExpand}
      // F-274: Open page with its words, as the map and list panes say it.
      expandLabel="Open page"
      position={position}
      // H5-151: the menu's add opens on the cellar the pane opened from.
      more={<ItemPaneMenu source={source} cellarId={cellarId} />}
    >
      <ItemPane
        itemId={bottle.itemId}
        itemType={bottle.type}
        cellarId={cellarId}
        source={source}
        pageHref={pageHref}
      />
    </DesktopPane>
  );
}
