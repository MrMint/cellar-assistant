/**
 * F-184 (RV1-8; Shell-Home "feed-scrolled", F-134's pattern): `/activity`'s
 * Back row sticks and carries a compact "Activity" that shows once the large
 * title has scrolled away; the large title stays the page's one `h1`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: () => {},
    push: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/activity",
  useSearchParams: () => new URLSearchParams(),
}));

const { ActivityBar, ACTIVITY_HEAD_ID } = await import("./ActivityBar");

describe("/activity's pinned compact bar (F-184)", () => {
  test("a sticky Back row with a compact title, and one large h1 the bar watches", () => {
    const html = renderToStaticMarkup(
      <ActivityBar parent="/" backLabel="Back to Home" />,
    );
    const header = /<header\b[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(header, /\bsticky\b/, header);
    // F-198 (V2-fid-13): the app's scroller pads 16, and a sticky `top-0`
    // pinned the bar 16 below its place in the flow, over the large title.
    // `-top-4` pins it where it sits, so the title is drawn in full.
    assert.match(header, /\s-top-4\b/, header);
    assert.doesNotMatch(header, /\stop-0\b/, header);
    assert.match(html, /aria-label="Back to Home"/);
    // The compact word sits inside the sticky header, unseen until scrolled.
    const inHeader = html.slice(0, html.indexOf("</header>"));
    assert.match(
      inHeader,
      /<span aria-hidden="true" data-slot="activity-compact-title" class="[^"]*\bopacity-0\b[^"]*">Activity<\/span>/,
    );
    // The large title is outside the sticky row, so it scrolls away.
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(
      html.slice(html.indexOf("</header>")),
      new RegExp(
        `<h1 id="${ACTIVITY_HEAD_ID}"[^>]*class="t-large\\b[^"]*">Activity</h1>`,
      ),
    );
  });
});
