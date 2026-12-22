"use client";

import { useReducedMotion } from "motion/react";
import NextLink from "next/link";
import * as navigation from "next/navigation";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { useLeaveOverlay } from "./overlays/layers";
import {
  inferKind,
  motionEnv,
  pathOf,
  type TransitionKind,
  transitionTypesFor,
} from "./transition-kind";

export type LinkProps = Omit<ComponentProps<typeof NextLink>, "onNavigate"> & {
  /**
   * Stretch the link's hit area over its nearest `relative` ancestor (a card
   * or a row), the "stretched link" pattern. The text
   * stays where it is; the whole tile becomes the target, and nested buttons
   * stay clickable by sitting above it (`relative z-10`).
   */
  overlay?: boolean;
  /** `hover` (the default for text links), `always`, or `none`. */
  underline?: "none" | "hover" | "always";
  /**
   * Which way the page moves (B05). Inferred from the href against the
   * current page when absent; an explicit `transitionTypes` wins over both.
   */
  kind?: TransitionKind;
};

/**
 * The current pathname, `/` when unknown. Read off the module namespace:
 * a test's partial `next/navigation` mock may have no `usePathname`, and a
 * named import of a missing export fails the whole file at load.
 */
export function useCurrentPath(): string {
  const readPathname = (navigation as Partial<typeof navigation>).usePathname;
  return readPathname?.() ?? "/";
}

/** The pathname a `next/link` href points at. */
const hrefPath = (href: LinkProps["href"], from: string): string =>
  typeof href === "string" ? pathOf(href, from) : (href.pathname ?? from);

/**
 * Shows the part of this page a `#id` link names, and puts focus on its first
 * control, with no history entry: Back goes to the page before (VP-4).
 */
const showPart = (id: string): boolean => {
  // A page kept hidden may hold the same id.
  const parts = [...document.querySelectorAll(`[id="${CSS.escape(id)}"]`)];
  const part = parts.find((each) => each.checkVisibility?.()) ?? parts[0];
  if (part === undefined) return false;
  part.scrollIntoView();
  part
    .querySelector<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]',
    )
    ?.focus({ preventScroll: true });
  return true;
};

const UNDERLINE = {
  none: "no-underline",
  hover: "no-underline hover:underline",
  always: "underline",
} as const;

/**
 * The app's link (it replaced the Joy-era `common/Link.tsx`). A `next/link` with the two
 * props callers actually used — `overlay` and `underline` — and a
 * `className`. Server components still render it directly (a client
 * component takes their serialisable props).
 *
 * It is also where B05 infers the View Transition type from the href
 * (`transition-kind.ts`): forward, back or a tab crossfade, and nothing under
 * reduced motion or without the API. The guard test
 * (`navigation-guard.test.ts`) keeps it the only `next/link` importer.
 */
export function Link({
  overlay = false,
  underline = "hover",
  className,
  kind,
  transitionTypes,
  ...props
}: LinkProps) {
  const pathname = useCurrentPath();
  const reducedMotion = useReducedMotion() ?? false;
  const leave = useLeaveOverlay();
  const types =
    transitionTypes ??
    transitionTypesFor(
      kind ?? inferKind(pathname, hrefPath(props.href, pathname)),
      motionEnv(reducedMotion),
    );
  return (
    <NextLink
      data-slot="link"
      className={cn(
        // The app's one focus style, the act-ink outline (visual audit 14).
        // A stretched link draws it inside its card (`-outline-offset-2`),
        // so a horizontal scroller's clip cannot cut it (audit 13).
        "rounded-xs underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2",
        UNDERLINE[underline],
        overlay &&
          "after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-[inherit] focus-visible:after:outline-2 focus-visible:after:outline-act-ink focus-visible:after:-outline-offset-2",
        className,
      )}
      {...props}
      // Next calls it for a tap it answers itself, just before it navigates.
      onNavigate={(event) => {
        const href =
          typeof props.href === "string"
            ? props.href
            : (props.href.pathname ?? "");
        if (href.startsWith("#") && showPart(href.slice(1))) {
          event.preventDefault();
          return;
        }
        leave(href);
      }}
      transitionTypes={types}
    />
  );
}
