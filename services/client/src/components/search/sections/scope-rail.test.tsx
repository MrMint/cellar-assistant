/**
 * R-52: the search page stays mounted behind the page you open, and its
 * effects run again on Back. The rail brings its lit chip into view sideways
 * and never scrolls the page, which lost your place in the results.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?q=rye" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams("q=rye"),
}));

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ScopeRail } = await import("./ScopeRail");

const realRect = Element.prototype.getBoundingClientRect;
const realInto = Element.prototype.scrollIntoView;
let pageScrolls = 0;
/** The lit chip's span; the rail is a 390 phone's. */
let chip = { left: 0, right: 0 };
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  pageScrolls = 0;
  Element.prototype.scrollIntoView = () => {
    pageScrolls += 1;
  };
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const span = this.matches("nav") ? { left: 0, right: 390 } : chip;
    return { ...span, top: 0, bottom: 44 } as DOMRect;
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  Element.prototype.getBoundingClientRect = realRect;
  Element.prototype.scrollIntoView = realInto;
});

const show = (mode: "visible" | "hidden") =>
  act(async () =>
    root.render(
      <Activity mode={mode}>
        <ScopeRail query="rye" focus="recipes" />
      </Activity>,
    ),
  );
const rail = () => document.querySelector("nav") as HTMLElement;

test("a chip past the edge comes into view, clear of the gutter", async () => {
  chip = { left: 380, right: 460 };
  await show("visible");
  assert.equal(rail().scrollLeft, 460 - (390 - 16));
  assert.equal(pageScrolls, 0);
});

test("Back moves neither the page nor a rail that already shows it", async () => {
  chip = { left: 100, right: 180 };
  await show("visible");
  await show("hidden");
  await show("visible");
  assert.equal(rail().scrollLeft, 0);
  assert.equal(pageScrolls, 0);
});
