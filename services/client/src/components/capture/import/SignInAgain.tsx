"use client";

import { Button } from "@/components/ui/button";
import { withReturnTo } from "@/utilities/sanitize-return-to";
import { importHref } from "../add/cold-add";
import type { ImportMode } from "./mode";

/**
 * The way back in once the session has ended (R-269). It comes back to this
 * screen, by its own address: from `md` up it is a dialog and the page's
 * address is another's. Type it opens there on the rows this tab kept.
 */
export function SignInAgain({
  mode,
  cellarId,
}: {
  mode: ImportMode;
  cellarId: string | null;
}) {
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={() =>
        window.location.assign(
          withReturnTo("/sign-in", importHref(mode, cellarId)),
        )
      }
    >
      Sign in
    </Button>
  );
}
