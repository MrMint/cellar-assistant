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
 * Whether the page's own entry, under `overlays` of them, has this address.
 * `false` where the browser can't list its entries.
 */
const sameAddressUnder = (overlays: number): boolean => {
  const { navigation } = window as {
    navigation?: {
      currentEntry?: { index: number } | null;
      entries?: () => readonly { url: string | null }[];
    };
  };
  const index = navigation?.currentEntry?.index;
  if (index === undefined) return false;
  const url = navigation?.entries?.()[index - overlays]?.url;
  return url === window.location.href;
};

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
    // Next puts a page left in the middle of a refresh back over the one gone
    // to, so ours waits for any already asked for. It also drops the router's
    // copy of the page behind, from before the save.
    const page = window.location.pathname;
    void invalidatePages()
      .catch(() => {})
      .then(() => {
        if (window.location.pathname === page)
          navigate.back({ steps: behind.steps });
      });
    return;
  }
  // A sheet still up holds the entry on top: the page's own is the one to go.
  if (overlays > 0 && !sameAddressUnder(overlays)) {
    // R-622: the sheet dropped `?barcode=` from its own entry only. A refresh
    // still under way as we step off it would push the address Next holds.
    const page = window.location.pathname;
    void invalidatePages()
      .catch(() => {})
      .then(() => {
        if (window.location.pathname !== page) return;
        // The sheet may have closed meanwhile, and taken its entry along.
        const left = overlayEntries();
        if (left > 0) leavePage(left);
        afterHistorySettles(() => navigate.replace(href));
      });
    return;
  }
  if (overlays > 0) leavePage(overlays);
  // Never before the refresh a save asks for (`refreshPages`): Next would push
  // the replace that a Server Action follows.
  afterHistorySettles(() => navigate.replace(href));
};
