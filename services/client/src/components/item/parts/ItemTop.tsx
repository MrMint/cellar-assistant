"use client";

import { type ReactNode, useState } from "react";
import { DesktopBack } from "@/components/shell/DesktopBack";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { ItemAppBar, ItemMoreButton } from "../ItemAppBar";
import { ItemMenu, type ItemMenuProps } from "./ItemMenu";

/** Back's name when it goes to `parent`: Home, or the bottle's cellar. */
const itemBackLabel = (parent: string, cellarName?: string): string => {
  if (parent === "/") return "Back to Home";
  return cellarName === undefined ? "Back" : `Back to ${cellarName}`;
};

/**
 * The item page's bar and its menu together. On a phone: Back and `⋯` as
 * glass discs over the hero. From `md` (DSA-86, DSA-89; Cellars-desktop
 * `item`): the desktop header's "‹ <cellar>" and an outlined "More" whose
 * menu is a popover with its keys, through `DesktopHeaderContent` (L4); no
 * breadcrumbs (L5). In the desktop pane (`pane`) it draws nothing: the
 * pane's own chrome closes it, and `ItemPane` draws the item's `⋯` (H-136).
 */
export function ItemTop({
  parent,
  cellarName,
  pane = false,
  bare = false,
  ...menu
}: Omit<ItemMenuProps, "open" | "onOpenChange" | "trigger" | "bar"> & {
  parent: string;
  cellarName?: string;
  pane?: boolean;
  /** No photo: the discs sit on the page (`ItemAppBar`'s `bare`). */
  bare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const desktop = useMediaQuery(breakpointUp("md"));
  if (pane) return null;
  const backLabel = itemBackLabel(parent, cellarName);
  const bar = (more: ReactNode) =>
    desktop ? (
      <DesktopHeaderContent
        back={<DesktopBack href={parent} label={backLabel} />}
        title={cellarName ?? menu.itemName}
        // The item's name is the page's h1 (ItemHero); the header's cellar
        // name is context, not a second heading before it (F-34).
        heading={false}
        actions={more}
      />
    ) : (
      <ItemAppBar
        parent={parent}
        backLabel={backLabel}
        itemName={menu.itemName}
        bare={bare}
        onMore={() => setOpen(true)}
      />
    );
  // One menu for both bars, so its sheets outlive the swap (R-274).
  return (
    <ItemMenu
      {...menu}
      open={open}
      onOpenChange={setOpen}
      trigger={desktop ? <ItemMoreButton aria-expanded={open} /> : undefined}
      bar={bar}
    />
  );
}
