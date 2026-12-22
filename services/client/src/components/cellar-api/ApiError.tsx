"use client";

import { ErrorIcon } from "@/components/app/icons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  type ApiFailure,
  SIGNED_OUT_MESSAGE,
  signInAgainHref,
} from "@/lib/api/result";
import { cn } from "@/lib/utils";

/**
 * One of the five typed errors, rendered.
 *
 * `message` comes from the actor and is written for a person; `code` is the
 * stable half and is only shown for the ones a viewer can act on. A
 * `NotFoundError` should generally not reach here — §1.6 makes it mean "no such
 * thing, or not yours", and pages render that as an empty state instead.
 *
 * `FORBIDDEN` is not a fault (Joy drew it amber, "warning"): it reads in ink,
 * with the danger hue kept for errors (`data-tone` says which). A session that
 * ended (`SIGNED_OUT`) is no fault either, and offers the way back in; the form
 * around it keeps what was typed.
 */
export function ApiError({
  error,
  title,
}: {
  error: ApiFailure;
  title?: string;
}) {
  const signedOut = error.message === SIGNED_OUT_MESSAGE;
  const forbidden = signedOut || error.code === "FORBIDDEN";
  return (
    <Alert
      variant={forbidden ? "default" : "destructive"}
      data-tone={forbidden ? "warning" : "danger"}
      className={cn(
        "border-transparent bg-surface-2",
        !forbidden && "border-destructive/60",
      )}
    >
      <ErrorIcon aria-hidden />
      {/* Wraps, as Joy's title did: a brand's name can be long. */}
      {title !== undefined && (
        <AlertTitle className="line-clamp-none">{title}</AlertTitle>
      )}
      <AlertDescription className={forbidden ? "text-ink-2" : undefined}>
        {error.message}
        {signedOut && (
          <Button
            type="button"
            variant="outline"
            // A whole page load: the next person's session starts clean.
            onClick={() => window.location.assign(signInAgainHref())}
          >
            Sign in
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
