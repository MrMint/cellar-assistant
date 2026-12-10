/**
 * F-146 (header F-51): DesktopPane's three heads. The bar head (opt in with
 * `pageLink`) is the search board's: a bar with a ghost "Item page ›" and
 * an outlined ×, the photo below it with no glass discs, then the body.
 * The photo head (discs over the photo) and the slim head (no `photo`,
 * FR-8) stay as their callers have them.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

const { DesktopPane } = await import("./DesktopPane");

const photo = <span data-photo="" />;

describe("DesktopPane heads (F-146)", () => {
  test("pageLink: a bar with the page link and Close, the photo below with no discs", () => {
    const markup = renderToStaticMarkup(
      <DesktopPane
        open
        onClose={() => {}}
        title="Barolo"
        photo={photo}
        pageLink="Item page"
        onExpand={() => {}}
        onNext={() => {}}
      >
        <p data-body="" />
      </DesktopPane>,
    );
    const bar = markup.indexOf('data-slot="pane-bar"');
    assert.ok(bar >= 0, "a bar head");
    assert.match(markup, />Item page</);
    assert.match(markup, /aria-label="Close"/);
    assert.doesNotMatch(markup, /data-slot="glass-disc"/);
    assert.doesNotMatch(markup, /aria-label="Open page"/);
    const at = markup.indexOf("data-photo");
    assert.ok(bar < at && at < markup.indexOf("data-body"), "bar, photo, body");
  });

  test("no pageLink: the photo head keeps its discs", () => {
    const markup = renderToStaticMarkup(
      <DesktopPane
        open
        onClose={() => {}}
        title="Barolo"
        photo={photo}
        onExpand={() => {}}
      >
        <p />
      </DesktopPane>,
    );
    assert.match(markup, /data-slot="glass-disc"/);
    assert.doesNotMatch(markup, /data-slot="pane-bar"/);
  });

  test("no photo: the slim head (FR-8) is unchanged", () => {
    const markup = renderToStaticMarkup(
      <DesktopPane open onClose={() => {}} title="Draft">
        <p />
      </DesktopPane>,
    );
    assert.match(markup, /data-slot="pane-head"/);
    assert.doesNotMatch(markup, /data-slot="(pane-bar|glass-disc)"/);
  });
});
