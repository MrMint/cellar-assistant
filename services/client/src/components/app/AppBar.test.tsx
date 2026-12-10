/**
 * F-238 (F-198, #1017): the app's scroller pads 16, and a sticky bar at
 * `top-0` stuck 16 below where it sits (its `-mt-4` pulls it into that
 * padding), over the large title under it. AppBar sets the offset once,
 * `-top-4`, so every page with a sticky bar is right without its own fix.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: () => {},
    push: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/me/settings",
  useSearchParams: () => new URLSearchParams(),
}));

const { AppBar } = await import("./AppBar");

const headerOf = (html: string) => /<header\b[^>]*>/.exec(html)?.[0] ?? "";

describe("AppBar sticky offset (F-238)", () => {
  test("a sticky bar pins at -top-4, matching its -mt-4, never top-0", () => {
    const header = headerOf(
      renderToStaticMarkup(<AppBar title="Settings" parent="/me" sticky />),
    );
    assert.match(header, /\bsticky\b/, header);
    assert.match(header, /\s-top-4\b/, header);
    assert.match(header, /\s-mt-4\b/, header);
    assert.doesNotMatch(header, /\stop-0\b/, header);
  });

  test("a bar that does not stick takes no offset", () => {
    const header = headerOf(
      renderToStaticMarkup(<AppBar title="Settings" parent="/me" />),
    );
    assert.doesNotMatch(header, /-top-4|\bsticky\b/, header);
  });
});
