"use client";

import { createContext, useCallback, useContext } from "react";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import type { PageQuery } from "../page-lists";

/**
 * F-156: the desktop pane (`ItemPane`) reads the item through urql's
 * `useQuery`, so a `router.refresh()` after a write re-reads the server page
 * underneath but never the pane. The pane puts its query's re-run here, and
 * the item's own writers refresh through `useRefreshAfterWrite`, which does
 * both. On the item page there is no pane: it is the router's refresh alone.
 * The router's refresh runs in the background (`useBackgroundRefresh`), so a
 * writer's pending state ends when its write answers.
 */
const PaneRefreshContext = createContext<(() => void) | null>(null);

export const PaneRefreshProvider = PaneRefreshContext.Provider;

/** What a write in the item's sections calls once it has landed. */
export function useRefreshAfterWrite(): () => void {
  const refresh = useBackgroundRefresh();
  const pane = useContext(PaneRefreshContext);
  return useCallback(() => {
    refresh();
    pane?.();
  }, [refresh, pane]);
}

/** Whether this is drawn in a pane beside a list, not on the item's page. */
export const useIsInPane = (): boolean =>
  useContext(PaneRefreshContext) !== null;

type QueryClient = {
  query: (
    document: never,
    variables: never,
    context: { requestPolicy: "network-only" },
  ) => {
    toPromise: () => Promise<{ data?: unknown; error?: Error | undefined }>;
  };
};

/**
 * The pane's `PageQuery` (F-156): the item page's lists walk past their first
 * 100 through the browser's urql client, as the server page walks them
 * through `apiServerQuery`. A failed read throws, as there.
 */
export function paneQuery(client: QueryClient): PageQuery {
  return (async (document: never, variables?: never) => {
    const result = await client
      .query(document, (variables ?? {}) as never, {
        requestPolicy: "network-only",
      })
      .toPromise();
    if (result.error !== undefined) throw result.error;
    return result.data;
  }) as PageQuery;
}
