"use client";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { useOffline } from "next/offline";
import {
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useTransition,
} from "react";
import { ErrorState } from "@/components/app/EmptyState";
import { CloudOff, ErrorIcon, ICON_STROKE } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { cn } from "@/lib/utils";
import type { ShellCopy } from "./shell-copy";

/**
 * The one layout behind every whole-page message (combined-error-01): the
 * not-found, error and offline states, the share pages' "Can't open this
 * list" and the offline page. A glyph in ink-3, the title in t-head, at most
 * one line under it in ink-2, and the one way out, an outlined button. It
 * sits near the top of the space the shell leaves, not in the middle of it,
 * so it reads the same on a phone and on a desktop column. An empty `body`
 * draws no line (an error says what happened and nothing more).
 */
export function ShellMessage({
  copy,
  icon,
  actions,
  footnote,
}: {
  copy: ShellCopy;
  icon: ReactNode;
  actions: ReactNode;
  footnote?: string | null;
}) {
  return (
    <div
      data-slot="shell-message"
      className="flex min-h-full flex-1 flex-col items-center gap-3 px-4 pt-24 pb-8 text-center"
    >
      <div
        aria-hidden
        className="text-glyph [&_svg:not([class*='size-'])]:size-6"
      >
        {icon}
      </div>
      <h1 className="t-head max-w-[420px] text-ink">{copy.title}</h1>
      {copy.body !== "" && (
        <p className="t-body max-w-[420px] text-ink-2">{copy.body}</p>
      )}
      <div className="flex flex-row gap-3 pt-1">{actions}</div>
      {footnote ? <p className="t-micro text-ink-3">{footnote}</p> : null}
    </div>
  );
}

/*
 * The shared error / offline / retry pattern (MC-error, J-38).
 *
 * Every part of a page that loads something and can fail says so the same
 * way, in the boards' words: "Couldn't load <what>", then "You're offline"
 * when that is why, then one outlined "Try again" that retries in place.
 * Never the error's own text ("[Network] Failed to fetch"): those are a
 * transport's words, not the viewer's, and say nothing they can act on.
 *
 * - `LoadError`: the §4 frame, for a section or a page body that failed.
 * - `LoadErrorRow`: the one light row, for the part of a page that failed
 *   while the rest stays (Landing offline: "Couldn't load places").
 * - `StalledLoad`: what a `LoadingShell` becomes when its wait runs out or
 *   the connection goes, so no skeleton waits forever (STATES-9).
 * - `useConnectionLost`, `describeLoadFailure`, `RetryButton`: the pieces,
 *   for a caller with a layout of its own.
 */

/**
 * Whether the connection is gone: the browser says it is offline, or (with
 * Next's `experimental.useOffline`) a router request failed for want of a
 * network. Online on the server and in the hydrating render.
 */
export function useConnectionLost(): boolean {
  const online = useOnlineStatus();
  const routerOffline = useOffline();
  return !online || routerOffline;
}

/**
 * The words for a load that failed (pure). `what` is what the viewer was
 * waiting for, in their words: "your cellars", "places", "this place".
 */
export function describeLoadFailure({
  what,
  offline,
}: {
  what: string;
  offline: boolean;
}): ShellCopy {
  return {
    title: `Couldn't load ${what}`,
    body: offline ? "You're offline" : "",
  };
}

/**
 * The one way out of a failed load: "Try again", retrying in place. While
 * the retry runs (the promise `onRetry` returns, or the transition it starts)
 * a spinner lies over the label and the button keeps its width, so the tap
 * visibly did something even when the retry fails again.
 */
export function RetryButton({
  onRetry,
  variant = "outline",
  className,
}: {
  onRetry: () => unknown;
  variant?: "outline" | "quiet";
  className?: string;
}) {
  const [retrying, startRetry] = useTransition();
  return (
    <Button
      variant={variant}
      className={cn("relative", className)}
      disabled={retrying}
      aria-busy={retrying || undefined}
      onClick={() =>
        startRetry(async () => {
          await onRetry();
        })
      }
    >
      <span className={retrying ? "opacity-0" : undefined}>Try again</span>
      {retrying && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner aria-hidden />
        </span>
      )}
    </Button>
  );
}

const failureGlyph = (offline: boolean): ReactNode =>
  offline ? (
    <CloudOff strokeWidth={ICON_STROKE} />
  ) : (
    <ErrorIcon strokeWidth={ICON_STROKE} />
  );

/**
 * A section or page body that failed to load: the §4 frame (KIT § 3
 * "Error"), announced as an alert, with "Try again" in place. `offline`
 * overrides the connection read, for a caller that already knows.
 */
export function LoadError({
  what,
  onRetry,
  offline: offlineProp,
  boxed = false,
  className,
}: {
  what: string;
  onRetry: () => unknown;
  offline?: boolean;
  boxed?: boolean;
  className?: string;
}) {
  const lost = useConnectionLost();
  const copy = describeLoadFailure({ what, offline: offlineProp ?? lost });
  return (
    <ErrorState
      illustration={failureGlyph(offlineProp ?? lost)}
      title={copy.title}
      reason={copy.body === "" ? undefined : copy.body}
      action={<RetryButton onRetry={onRetry} />}
      boxed={boxed}
      className={className}
    />
  );
}

/**
 * The one light row for the part of a page that couldn't load while the
 * rest stays (Shell-Home note §6): "Couldn't load places", "You're offline"
 * under it when that is why, and a quiet "Try again" at the end. At least
 * 44 px tall.
 */
export function LoadErrorRow({
  what,
  onRetry,
  offline: offlineProp,
  className,
}: {
  what: string;
  onRetry: () => unknown;
  offline?: boolean;
  className?: string;
}) {
  const lost = useConnectionLost();
  const offline = offlineProp ?? lost;
  const copy = describeLoadFailure({ what, offline });
  return (
    <div
      role="alert"
      data-slot="load-error-row"
      className={cn("flex min-h-11 items-center gap-3 py-1", className)}
    >
      <span
        aria-hidden
        className="shrink-0 text-glyph [&_svg:not([class*='size-'])]:size-5"
      >
        {failureGlyph(offline)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="t-body block text-ink">{copy.title}</span>
        {copy.body !== "" && (
          <span className="t-cap block text-ink-2">{copy.body}</span>
        )}
      </span>
      <RetryButton onRetry={onRetry} variant="quiet" className="shrink-0" />
    </div>
  );
}

/**
 * How long a loading shell waits, online, before it says the load failed.
 * STATES-9: with the API hung, every page sat on its skeleton for 40 s and
 * more. Long enough for a slow phone network; short enough that the viewer
 * is not left guessing.
 */
export const LOAD_STALL_MS = 12_000;

/**
 * Whether a load that began at mount has waited too long: at once when the
 * connection is gone, after `afterMs` otherwise. `restart` begins the wait
 * again (after a retry). False on the server and in the first render, so a
 * load that answers in time never draws a failure.
 */
export function useLoadStalled(afterMs: number = LOAD_STALL_MS): {
  stalled: boolean;
  offline: boolean;
  restart: () => void;
} {
  const offline = useConnectionLost();
  const [timedOut, setTimedOut] = useState(false);
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` is the restart signal; a retry begins the wait again.
  useEffect(() => {
    setTimedOut(false);
    const timer = window.setTimeout(() => setTimedOut(true), afterMs);
    return () => window.clearTimeout(timer);
  }, [afterMs, round]);
  return {
    stalled: offline || timedOut,
    offline,
    restart: () => setRound((value) => value + 1),
  };
}

/**
 * The end of a `LoadingShell`'s wait, rendered inside it: nothing while the
 * load may still answer, then the §4 frame ("Couldn't load <what>", "You're
 * offline" when that is why) with "Try again", which re-requests the route
 * (`router.refresh()`; a reload outside the router) and waits again.
 * `LoadingShell` hides its placeholders while this shows.
 */
export function StalledLoad({
  what,
  afterMs,
}: {
  what: string;
  afterMs?: number;
}) {
  const { stalled, offline, restart } = useLoadStalled(afterMs);
  // Not `useRouter()`, which throws outside an app router: a shell also
  // renders in tests and in the kit gallery.
  const router = useContext(AppRouterContext);
  if (!stalled) return null;
  return (
    <div data-load-stalled="" className="px-4">
      <LoadError
        what={what}
        offline={offline}
        onRetry={() => {
          restart();
          if (router) router.refresh();
          else window.location.reload();
        }}
      />
    </div>
  );
}
