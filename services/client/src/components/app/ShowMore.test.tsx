/** One "Show more" everywhere (visual audit 4, 5). */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import { ShowMore } from "./ShowMore";

const render = (node: React.ReactElement) =>
  stripStyleBlocks(renderToStaticMarkup(node));

describe("ShowMore", () => {
  test("idle: the quiet button, centred, enabled, no spinner", () => {
    const html = render(<ShowMore pending={false} onClick={() => {}} />);
    assert.match(html, /data-variant="quiet"/);
    assert.match(html, /self-center/);
    assert.match(html, />Show more</);
    assert.doesNotMatch(html, / disabled=""/);
    assert.doesNotMatch(html, /aria-busy/);
    assert.doesNotMatch(html, /absolute inset-0/);
  });

  test("pending: same label, faded, spinner laid over it, busy", () => {
    const html = render(<ShowMore pending onClick={() => {}} />);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, / disabled=""/);
    assert.match(html, /<span class="opacity-0">Show more<\/span>/);
    assert.match(html, /class="absolute inset-0 flex/);
    assert.doesNotMatch(html, />Loading/);
  });

  test("disabled for another reason, and an sr-only addition", () => {
    const html = render(
      <ShowMore pending={false} disabled onClick={() => {}}>
        <span className="sr-only"> in Shared</span>
      </ShowMore>,
    );
    assert.match(html, / disabled=""/);
    assert.match(html, /sr-only"> in Shared/);
  });
});
