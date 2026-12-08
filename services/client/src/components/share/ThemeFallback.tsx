"use client";

import { useLayoutEffect } from "react";
import {
  parseThemeChoice,
  resolveTheme,
  THEME_COLOR,
  THEME_COOKIE,
} from "@/lib/theme";

const LIGHT_QUERY = "(prefers-color-scheme: light)";

/**
 * Applies the person's theme to `<html>` when the pre-paint script could not
 * (FI3-19). A share link that is gone (`notFound()`) or that redirects a
 * signed-in viewer into the app answers with Next's `__next_error__`
 * document, and React builds the real `<html>` on the client; an inline
 * script React creates never runs, so `data-theme` was missing and `:root`'s
 * dark theme stood in the light row. This does what `THEME_SCRIPT` does,
 * from the same cookie, without writing it. A page the script reached
 * already carries `data-theme`, and this leaves it alone.
 */
export function applyMissingTheme(
  html: HTMLElement,
  cookie: string,
  prefersLight: boolean,
): boolean {
  if (html.hasAttribute("data-theme")) return false;
  const match = new RegExp(`(?:^|;\\s*)${THEME_COOKIE}=([^;]*)`).exec(cookie);
  const choice = parseThemeChoice(match?.[1]);
  const resolved = resolveTheme(choice, prefersLight);
  html.setAttribute("data-theme-choice", choice);
  html.setAttribute("data-theme", resolved);
  html.ownerDocument
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => {
      meta.setAttribute("content", THEME_COLOR[resolved]);
    });
  return true;
}

export function ThemeFallback() {
  useLayoutEffect(() => {
    const query = window.matchMedia(LIGHT_QUERY);
    const applied = applyMissingTheme(
      document.documentElement,
      document.cookie,
      query.matches,
    );
    if (!applied || document.documentElement.dataset.themeChoice !== "phone") {
      return;
    }
    // Phone follows the OS, as the script would have.
    const follow = () => {
      document.documentElement.removeAttribute("data-theme");
      applyMissingTheme(
        document.documentElement,
        document.cookie,
        query.matches,
      );
    };
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);
  return null;
}
