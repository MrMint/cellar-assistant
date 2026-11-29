"use server";

import { revalidatePath } from "next/cache";

/**
 * After a write: drop every page the client router holds, not just the
 * current one.
 *
 * The router keeps a dynamic page for `staleTimes.dynamic` (30 s,
 * `next.config.mjs`) so a tab revisit is instant. `router.refresh()` only
 * clears the *current* route's entry, so a different tab visited in that
 * window could show its pre-write state. `revalidatePath("/", "layout")`
 * from a Server Action purges the whole client cache and re-renders the
 * current page in the action's own response (bundled docs:
 * 03-api-reference/04-functions/revalidatePath.md, "Revalidating all
 * data"), so it replaces the refresh rather than adding a second request.
 * There is no server-side data cache here (Cache Components: no user data is
 * under `"use cache"`, so every signed-in read runs per request), so nothing
 * else is invalidated; under Partial Prefetching the call also refreshes the
 * prefetched route shells. `completeSignOut` uses the same call.
 */
export async function invalidatePages(): Promise<void> {
  revalidatePath("/", "layout");
}
