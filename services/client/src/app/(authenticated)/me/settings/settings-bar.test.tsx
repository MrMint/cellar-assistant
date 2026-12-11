/**
 * H5C-me-4: `/me/settings` from `md` names itself in the desktop header,
 * Back to Me beside it, as `/me` and `/activity` do; the phone keeps its own
 * bar, which hides from `md` so the page is not titled twice.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, back: () => {} }),
  usePathname: () => "/me/settings",
  // TabBar (via AppBar's MeAvatar) imports it by name (3406d4ca).
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: ({
    back,
    title,
  }: {
    back?: ReactNode;
    title: ReactNode;
  }) => (
    <div data-test="desktop-header">
      {back}
      <span data-test="desktop-title">{title}</span>
    </div>
  ),
}));

const { SettingsBar } = await import("./SettingsBar");

describe("Settings' header (H5C-me-4)", () => {
  const html = renderToStaticMarkup(<SettingsBar />);

  test("from md the desktop header says Settings, with Back to Me", () => {
    assert.match(html, /data-test="desktop-title">Settings</);
    assert.match(html, /<a\b(?=[^>]*href="\/me")[^>]*aria-label="Back to Me"/);
  });

  test("the phone's bar hides from md, and is the page's h1 there", () => {
    assert.match(html, /data-slot="app-bar"[^>]*class="[^"]*md:hidden/);
    assert.match(html, /<h1[^>]*>Settings<\/h1>/);
    // F-49: AppBar's own title, t-screen, not a hand-made t-head h1.
    assert.match(html, /<h1 class="[^"]*\bt-screen\b[^"]*">Settings<\/h1>/);
  });

  test("the page draws the bar, not an AppBar of its own", () => {
    const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");
    assert.ok(page.includes("<SettingsBar />"));
    assert.ok(!page.includes("<AppBar"));
  });
});
