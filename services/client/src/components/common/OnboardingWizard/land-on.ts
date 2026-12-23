import { pageBehind } from "@/components/app/nav-history";
import {
  afterHistorySettles,
  leavePage,
  overlayEntries,
} from "@/components/app/overlays/layers";
import type { Navigate } from "@/components/app/useNavigate";
import { invalidatePages } from "@/lib/cache/invalidate-pages";

/** `/add`, and a cellar's own (`/cellars/x/items/add`). */
const onAddPage = (): boolean => /\/add(?:\/|$)/.test(window.location.pathname);

/**
 * R-610: where a finished add goes on to. The add page is not one to go Back
 * to then (LB49, LB51): the next page takes its place, or, when that is the
 * page it was opened from, it steps back there. In the dialog there is no add
 * page, so it goes on from the page under it.
 */
export const landOn = (
  navigate: Pick<Navigate, "push" | "replace" | "back">,
  href: string,
): void => {
  if (!onAddPage()) {
    navigate.push(href);
    return;
  }
  const overlays = overlayEntries();
  const behind = pageBehind(overlays);
  if (
    behind !== null &&
    behind.path === new URL(href, window.location.href).pathname
  ) {
    // Back shows the router's kept copy, from before the save.
    window.addEventListener(
      "popstate",
      () => setTimeout(() => void invalidatePages().catch(() => {}), 0),
      { once: true },
    );
    navigate.back({ steps: behind.steps });
    return;
  }
  if (overlays === 0) {
    navigate.replace(href);
    return;
  }
  // A sheet still up holds the entry on top: the page's own is the one to go.
  leavePage(overlays);
  afterHistorySettles(() => navigate.replace(href));
};
