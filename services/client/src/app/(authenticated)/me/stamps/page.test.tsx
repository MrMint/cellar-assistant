/**
 * F-69 (WALK-B-22): /me/stamps names itself with AppBar's own title, the
 * pushed page's 28/32 light `t-screen`, not a 16/600 `t-head` of its own.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ prefetch: () => {}, push: () => {}, back: () => {} }),
  usePathname: () => "/me/stamps",
}));
mock.module("@/components/user/MeStamps", () => ({ MeStamps: () => null }));

const { default: MeStampsPage } = await import("./page");

describe("/me/stamps header (F-69)", () => {
  test("the title is AppBar's screen title", () => {
    const html = renderToStaticMarkup(<MeStampsPage />);
    const h1 = /<h1[^>]*class="([^"]*)"[^>]*>Stamps<\/h1>/.exec(html);
    assert.ok(h1, html.slice(0, 400));
    assert.match(h1[1] ?? "", /\bt-screen\b/);
    assert.doesNotMatch(h1[1] ?? "", /\bt-head\b/);
  });
});
