"use client";

import type { ReactNode } from "react";
import { Pour } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { useItemActions } from "../ItemActions";

/**
 * F-201 (Home-desktop `search`): the search pane's two actions under the
 * title — Check in, the one solid, then Add to a list — before "In your
 * cellars". Check in logs from the page's default bottle (`logDrink()`),
 * the bottle the bottle block's own Check in would have used.
 */
export function PaneLead({ addToList }: { addToList: ReactNode }) {
  const actions = useItemActions();
  return (
    <div data-slot="item-pane-lead" className="flex flex-wrap gap-3">
      <Button aria-haspopup="dialog" onClick={() => actions?.logDrink()}>
        <Pour aria-hidden />
        Check in
      </Button>
      {addToList}
    </div>
  );
}
