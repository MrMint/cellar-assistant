"use client";

import { useEffect } from "react";
import { CloudOff, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import { buttonVariants } from "@/components/ui/button-variants";
import { onceBackOnline } from "@/lib/pwa/connectivity";
import { RetryButton, ShellMessage, useConnectionLost } from "./ShellMessage";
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
  const online = !useConnectionLost();

  useEffect(() => {
    console.error(error);
  }, [error]);

  // The offline copy promises "It opens by itself when you're back": keep it.
  // Listening whatever `online` says now: the `online` event re-renders this
  // before a listener tied to `online` would hear it.
  useEffect(() => onceBackOnline(window, () => retry()), [retry]);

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
          {/* `retry` refreshes in a transition; RetryButton holds it in its
              own, so the tap shows while the server renders again (UX lane:
              a retry that failed again left the page looking untouched). */}
          <RetryButton onRetry={retry} />
          <GoHomeLink />
        </>
      }
    />
  );
}
