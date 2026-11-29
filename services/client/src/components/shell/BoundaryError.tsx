"use client";

import { useEffect, useTransition } from "react";
import { CloudOff, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Spinner } from "@/components/ui/spinner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { ShellMessage } from "./ShellMessage";
import { describeBoundaryError, errorReference } from "./shell-copy";

/**
 * The way out of an error or offline page (touch audit 9): an installed PWA
 * has no browser chrome, so without it the person is stuck until they kill
 * the app. A plain `<a>` on purpose: a whole-document load of Home, since the
 * client router or the layout may be what failed.
 */
export function GoHomeLink() {
  return (
    <a href="/" className={buttonVariants({ variant: "quiet" })}>
      Go home
    </a>
  );
}

/**
 * What `error.tsx` and `global-error.tsx` render. `retry` is Next 16's: it
 * re-fetches the segment's server components and re-renders, where the older
 * `reset` only re-rendered the client tree — which, for an error thrown by a
 * server component, just threw again.
 */
export function BoundaryError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const online = useOnlineStatus();
  // `retry` refreshes in a transition; holding it in ours shows that the tap
  // did something while the server renders again (UX lane: a retry that
  // failed again left the page looking untouched).
  const [retrying, startRetry] = useTransition();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ShellMessage
      copy={describeBoundaryError({ online })}
      icon={
        online ? (
          <ErrorIcon strokeWidth={ICON_STROKE} />
        ) : (
          <CloudOff strokeWidth={ICON_STROKE} />
        )
      }
      footnote={errorReference(error.digest)}
      actions={
        <>
          <Button
            variant="outline"
            // The spinner lies over the label, so the button keeps its width.
            className="relative"
            disabled={retrying}
            aria-busy={retrying || undefined}
            onClick={() => startRetry(() => retry())}
          >
            <span className={retrying ? "opacity-0" : undefined}>
              Try again
            </span>
            {retrying && (
              <span className="absolute inset-0 flex items-center justify-center">
                <Spinner aria-hidden />
              </span>
            )}
          </Button>
          <GoHomeLink />
        </>
      }
    />
  );
}
