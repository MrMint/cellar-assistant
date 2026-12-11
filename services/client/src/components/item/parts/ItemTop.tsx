"use client";

import { useState } from "react";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { ItemAppBar, ItemDesktopBack, ItemMoreButton } from "../ItemAppBar";
import { ItemMenu, type ItemMenuProps } from "./ItemMenu";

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
}: Omit<ItemMenuProps, "open" | "onOpenChange" | "trigger"> & {
  parent: string;
  cellarName?: string;
  pane?: boolean;
  /** No photo: the discs sit on the page (`ItemAppBar`'s `bare`). */
  bare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const desktop = useMediaQuery(breakpointUp("md"));
  if (pane) return null;
  if (desktop) {
    return (
      <DesktopHeaderContent
        back={
          <ItemDesktopBack
            parent={parent}
            label={cellarName === undefined ? "Back" : `Back to ${cellarName}`}
          />
        }
        title={cellarName ?? menu.itemName}
        // The item's name is the page's h1 (ItemHero); the header's cellar
        // name is context, not a second heading before it (F-34).
        heading={false}
        actions={
          <ItemMenu
            {...menu}
            open={open}
            onOpenChange={setOpen}
            trigger={<ItemMoreButton aria-expanded={open} />}
          />
        }
      />
    );
  }
  return (
    <>
      <ItemAppBar
        parent={parent}
        cellarName={cellarName}
        itemName={menu.itemName}
        bare={bare}
        onMore={() => setOpen(true)}
      />
      <ItemMenu {...menu} open={open} onOpenChange={setOpen} />
    </>
  );
}
