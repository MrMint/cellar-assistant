"use client";

import { useRef } from "react";
import { canGoBack } from "@/components/app/nav-history";
import {
  afterHistorySettles,
  onOverlayEntry,
} from "@/components/app/overlays/layers";
import { expectPop } from "@/components/app/traverse-transition";
import { useNavigate } from "@/components/app/useNavigate";
import { importHref, reopenAddOnReturn } from "../add/cold-add";
import { landedHref } from "../batch/landing";
import type { ImportFrom } from "./mode";

/**
 * How imports' screen goes: back to the page it was over, or on to a cellar.
 * It goes once. Whoever calls marks `left` first, so that a popstate on the
 * way, which closes the layer again, doesn't leave again.
 */
export function useLeaving({
  onLeave,
  onEnd,
  from,
}: {
  /** From `md` up it is a dialog the shell holds (F-205), closed there. */
  onLeave: ((toAdd: boolean) => void) | undefined;
  onEnd: (() => void) | undefined;
  /** What Back goes to, when that isn't Add (R-388). */
  from?: ImportFrom | undefined;
}) {
  const navigate = useNavigate();
  const left = useRef(false);
  const page = useRef(
    typeof window === "undefined" ? null : window.location.pathname,
  );

  // F-206 (V2-b-11): leaving is one step to the page Add was open over,
  // taken once. Each popstate on the way closes this dialog's layer again,
  // which would leave again: one more back per landing, past that page.
  // From the dialog's own entry the step is two entries (that entry and
  // this page's) in one traversal; after the browser's back has already
  // popped the dialog's entry, it is one. Back to Add asks for Add again
  // where it lands.
  const back = (toAdd: boolean, cellarId: string | undefined) => {
    if (onLeave !== undefined) {
      onLeave(toAdd);
      return;
    }
    // Back passed this page by: it is left already.
    if (window.location.pathname !== page.current) return;
    // This took Type it's place, so Back puts it there again.
    if (from === "type") {
      const type = importHref("type", cellarId ?? null);
      land(type, type);
      return;
    }
    if (toAdd && from === undefined) reopenAddOnReturn(cellarId);
    if (!canGoBack()) {
      navigate.replace(cellarId === undefined ? "/" : landedHref(cellarId, []));
    } else if (onOverlayEntry()) {
      expectPop("back");
      window.history.go(-2);
    } else navigate.back();
  };

  /** On to `href`; `shelf` is its page, which may be the one behind. */
  const land = (href: string, shelf: string) => {
    left.current = true;
    if (onLeave === undefined) {
      onEnd?.();
      const go = () => navigate.replace(href);
      if (!onOverlayEntry()) {
        go();
        return;
      }
      // R-241: the shelf takes the place of this page, not only of the sheet's
      // own entry over it, or Back from there opens Type it again, new.
      window.addEventListener("popstate", () => afterHistorySettles(go), {
        once: true,
      });
      window.history.back();
      return;
    }
    // DESK-2: over a page, landing may be the page already there, so the
    // dialog closes itself, and goes once its history entry is off.
    onLeave(false);
    afterHistorySettles(() => {
      if (window.location.pathname === shelf) navigate.replace(href);
      else navigate.push(href);
    });
  };

  return { left, back, land };
}
