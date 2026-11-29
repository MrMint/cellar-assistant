/**
 * AppBar keeps Back's slot until history is known (visual audit 12): the
 * first paint (server and hydration) of a page with no `parent` reserves
 * 44 px, so the title does not jump right when Back appears after mount.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/brands/1",
  useSearchParams: () => new URLSearchParams(),
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { AppBar } = await import("./AppBar");

const SLOT = /data-slot="app-bar-back-slot"/;
const BACK = /aria-label="Back"/;

describe("AppBar first paint", () => {
  test("no parent: the slot is held, no Back yet", () => {
    const html = renderToStaticMarkup(<AppBar title="Brand" />);
    assert.match(html, SLOT);
    assert.doesNotMatch(html, BACK);
  });
  test("a parent: Back at once, no slot", () => {
    const html = renderToStaticMarkup(
      <AppBar title="Barolo" parent="/cellars" />,
    );
    assert.match(html, BACK);
    assert.doesNotMatch(html, SLOT);
  });
  test("a root page: neither", () => {
    const html = renderToStaticMarkup(<AppBar title="Cellars" root />);
    assert.doesNotMatch(html, BACK);
    assert.doesNotMatch(html, SLOT);
  });
});
