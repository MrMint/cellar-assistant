"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/app/EmptyState";
import { CloudOff, ErrorIcon } from "@/components/app/icons";
import { GlyphDisc } from "@/components/cellar/list/ListBody";
import { ListDeskHeader, ListTitle } from "@/components/cellar/list/ListHeader";
import {
  RetryButton,
  useConnectionLost,
} from "@/components/shell/ShellMessage";
import { onceBackOnline } from "@/lib/pwa/connectivity";

const SEARCH = {
  scope: "cellars",
  placeholder: "Search all bottles",
} as const;

/**
 * All bottles that did not load (All-bottles `error`): the page's own title
 * and Back, what happened, and an outlined Try again. Nothing in the URL is
 * lost, so a retry reads the same search and filters.
 */
export default function AllBottlesError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const offline = useConnectionLost();
  useEffect(() => {
    console.error(error);
  }, [error]);
  useEffect(() => onceBackOnline(window, () => retry()), [retry]);
  return (
    <div className="-mt-1 flex flex-col gap-4 md:mt-0 md:px-4 md:pt-1">
      <ListDeskHeader back title="All bottles" search={SEARCH} />
      <ListTitle back title="All bottles" />
      <ErrorState
        illustration={<GlyphDisc glyph={offline ? CloudOff : ErrorIcon} />}
        title="Your bottles didn’t load"
        reason={offline ? "You’re offline" : undefined}
        action={<RetryButton onRetry={retry} />}
        className="py-16"
      />
    </div>
  );
}
