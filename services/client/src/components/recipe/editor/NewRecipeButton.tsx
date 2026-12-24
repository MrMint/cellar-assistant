"use client";

import { useEffect, useState } from "react";
import { Add } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { NewRecipeSheet } from "./NewRecipeSheet";

/**
 * The Bar page's ＋ (X15): "New recipe", opening Photo · Paste · Type. The
 * same place the old orphaned generator never had a door to.
 */
export function NewRecipeButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  // A row that navigates leaves the sheet open (`NewRecipeSheet`), and this
  // page is hidden rather than unmounted: close it once the page is left, or
  // Back brings it up again (RECIPES-11).
  useEffect(() => () => setOpen(false), []);
  const aiOffered = isOffered(useAiCapabilities(), "recipePhoto");
  return (
    <>
      {/* CROSS-LOT "Header create buttons": outlined secondary; the teal
          primary belongs to the content. */}
      <Button
        variant="outline"
        className={className}
        aria-label="New recipe"
        onClick={() => setOpen(true)}
      >
        <Add aria-hidden />
        {/* R-538: under 360 px the page's title needs the second word's room. */}
        <span>
          New<span className="max-[359px]:hidden"> recipe</span>
        </span>
      </Button>
      <NewRecipeSheet
        open={open}
        onOpenChange={setOpen}
        aiOffered={aiOffered}
      />
    </>
  );
}
