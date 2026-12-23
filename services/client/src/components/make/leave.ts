import { canGoBack } from "@/components/app/nav-history";
import type { Navigate } from "@/components/app/useNavigate";
import { invalidatePages } from "@/lib/cache/invalidate-pages";

/**
 * Leave a full-screen surface (Make mode, the recap deck) the way it was
 * entered: history Back when an in-app page sits behind it, so the surface
 * does not stay in the stack for the next Back to re-enter (CR-6), and a
 * `replace` to its parent on a cold open, which leaves nothing behind either.
 */
export function leaveTo(
  navigate: Navigate,
  fallback: string,
  hasHistory: boolean = canGoBack(),
): void {
  if (hasHistory) navigate.back({ kind: "back" });
  else navigate.replace(fallback, { kind: "back" });
}

/**
 * {@link leaveTo} after a save, with the page behind asked for afresh: Back
 * shows the router's kept copy, from before the save. The refresh waits for
 * the traversal, because a Server Action in flight cancels a `back()`.
 */
export function leaveSaved(
  navigate: Navigate,
  fallback: string,
  hasHistory: boolean = canGoBack(),
): void {
  const refresh = () => void invalidatePages().catch(() => {});
  if (hasHistory)
    window.addEventListener("popstate", () => setTimeout(refresh, 0), {
      once: true,
    });
  leaveTo(navigate, fallback, hasHistory);
  if (!hasHistory) refresh();
}
