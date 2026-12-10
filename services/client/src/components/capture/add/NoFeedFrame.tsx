"use client";

import { type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { useNoFeedPage } from "../CaptureChrome";

export type NoFeedFrameProps = {
  /** The page's glyph, drawn at 48 in a 96 px card disc. */
  glyph: ReactNode;
  title: string;
  body: string;
  main: { word: string; onClick: () => void; look: "solid" | "outline" };
  /** At most one quiet text action under the main one. */
  second?: { word: string; onClick: () => void };
  /** `group` for the first ask (a question), `alert` for a failure. */
  role?: "group" | "alert";
  slot?: string;
};

/**
 * Capture-Camera's no-feed page (R8 §4, "Empty and error frames"): a 48 px
 * glyph in a 96 px card disc, a head at 20/24 and weight 300, one line of
 * body, one action, and at most one quiet text action. A way forward is
 * solid, a retry an outline. Mounted inside a `CaptureScope` it turns the
 * page to the person's theme: a page with no picture is not a viewfinder.
 */
export function NoFeedFrame({
  glyph,
  title,
  body,
  main,
  second,
  role = "alert",
  slot = "no-feed",
}: NoFeedFrameProps) {
  useNoFeedPage();
  const titleId = useId();
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is `group` or `alert`, and both take a name; biome cannot read a role from a prop.
    <div
      role={role}
      aria-labelledby={titleId}
      data-slot={slot}
      className="flex size-full flex-col items-center justify-center gap-2 px-6 text-center"
    >
      <div
        aria-hidden
        className="mb-2 flex size-24 items-center justify-center rounded-full bg-card text-glyph [&_svg]:size-12"
      >
        {glyph}
      </div>
      <p id={titleId} className="t-quote font-light leading-6 text-ink">
        {title}
      </p>
      <p className="t-cap text-ink-2">{body}</p>
      <Button
        variant={main.look === "solid" ? "default" : "outline"}
        className="mt-2 min-w-46"
        onClick={() => {
          feedback(main.look === "solid" ? "primary" : "press");
          main.onClick();
        }}
      >
        {main.word}
      </Button>
      {second !== undefined && (
        <Button
          variant="quiet"
          className="mt-1"
          onClick={() => {
            feedback("press");
            second.onClick();
          }}
        >
          {second.word}
        </Button>
      )}
    </div>
  );
}
