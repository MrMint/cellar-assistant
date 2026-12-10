"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ICON_STROKE, Offline } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

/**
 * Lists-desktop `error` (and the phone's): "Couldn't load this list", why
 * in words (offline, or the server's failure), and Try again. It sits in the
 * rows' place from `md`, so the page's columns hold their positions.
 */
export function ListLoadError({ message }: { message: string }) {
  const router = useRouter();
  const online = useOnlineStatus();
  const [retrying, startRetry] = useTransition();
  return (
    <div className="flex items-start gap-6">
      <div className="hidden w-42 shrink-0 md:block" />
      <div
        role="alert"
        data-slot="list-error"
        className="flex min-w-0 max-w-180 flex-1 flex-col items-center gap-3 px-6 pt-24 text-center"
      >
        <span className="mb-2 flex size-24 items-center justify-center rounded-full bg-card">
          <Offline
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-9 text-glyph md:size-12"
          />
        </span>
        <p className="t-title m-0 font-light text-ink">
          Couldn’t load this list
        </p>
        <span className="t-cap text-ink-2">
          {online ? message : "You’re offline"}
        </span>
        <Button
          variant="outline"
          disabled={retrying}
          aria-busy={retrying || undefined}
          onClick={() => startRetry(() => router.refresh())}
        >
          {retrying && <Spinner aria-hidden />}
          Try again
        </Button>
      </div>
      <div className="hidden w-90 shrink-0 md:block" />
    </div>
  );
}
