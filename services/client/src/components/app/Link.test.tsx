/**
 * The app's link: a tap tells the overlays it leaves (history-1), and a
 * `#id` link shows its part of the page with no history entry (VP-4).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/wines/1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** Where Next's link went, and whether that would have moved the history. */
const went: string[] = [];
let entryKept: boolean | undefined;
mock.module("next/link", () => ({
  default: ({
    onNavigate,
    transitionTypes: _types,
    href,
    ...props
  }: {
    onNavigate?: (event: { preventDefault: () => void }) => void;
    transitionTypes?: string[];
    href: string;
  }) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        let stopped = false;
        onNavigate?.({
          preventDefault: () => {
            stopped = true;
          },
        });
        entryKept = pushTakesEntry();
        if (!stopped) went.push(href);
      }}
    />
  ),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { pushTakesEntry, resetLayers } = await import("./overlays/layers");
const { Link } = await import("./Link");

let root: ReturnType<typeof createRoot>;
const tap = async (href: string) => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <>
        <Link href={href}>Go</Link>
        <section id="your-review">
          <p>Your rating</p>
          <button type="button">Rate it</button>
        </section>
      </>,
    ),
  );
  await act(async () => document.querySelector("a")?.click());
};

beforeEach(() => {
  went.length = 0;
  entryKept = undefined;
  resetLayers();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  window.history.replaceState(null, "");
});

test("history-1: a tap over an overlay's entry holds our own Back off it", async () => {
  window.history.replaceState({ caOverlay: 1 }, "");
  await tap("/wines/2");
  assert.deepEqual(went, ["/wines/2"]);
  assert.equal(entryKept, true);
});

test("VP-4: a link to a part of the page scrolls and focuses, and goes nowhere", async () => {
  const seen: string[] = [];
  const old = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function () {
    seen.push(this.id);
  };
  const entries = window.history.length;
  try {
    await tap("#your-review");
  } finally {
    Element.prototype.scrollIntoView = old;
  }
  assert.deepEqual(went, []);
  assert.deepEqual(seen, ["your-review"]);
  assert.equal(document.activeElement?.tagName, "BUTTON");
  assert.equal(window.history.length, entries);
});

test("a part that isn't here is left to the browser's way", async () => {
  await tap("#nowhere");
  assert.deepEqual(went, ["#nowhere"]);
});
