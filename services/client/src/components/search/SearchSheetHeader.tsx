"use client";

/**
 * `/search`'s heading (F-103, FR-2): the shell shows the tab bar here now,
 * and Recipes-Search draws no top bar and no Close, so on a phone the page's
 * one h1 is for screen readers only. From `md` the desktop header names the
 * page ("Search", `SearchDesktopHeader`), so this one steps aside there and
 * the page keeps one h1 at every width. The old sheet header and its Close
 * are gone (H-123), and so is its intro line (J-41).
 */
export function SearchHeading() {
  return <h1 className="sr-only md:hidden">Search</h1>;
}
