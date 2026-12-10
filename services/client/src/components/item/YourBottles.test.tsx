/**
 * F-267 (V3-fid-12, Home-desktop `search`): in the search pane's lead the
 * bottle block reads "In your cellars" first, with its rows, and the bottle
 * state (percent left, its level) after them. The item page keeps its order.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/teas/t-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

mock.module("urql", () => ({
  useQuery: () => [{ data: undefined, fetching: false }, () => {}],
  useMutation: () => [{}, async () => ({ data: {} })],
  useClient: () => ({}),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {},
    push: () => {},
    replace: () => {},
    prefetch: () => {},
    back: () => {},
  }),
  usePathname: () => "/teas/t-1",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { YourBottles } = await import("./YourBottles");
const { ItemActionsProvider } = await import("./ItemActions");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const open = {
  id: "b-1",
  cellarId: "c-1",
  cellarName: "Garage",
  openAt: "2026-10-01T00:00:00Z",
  emptyAt: null,
  percentageRemaining: 60,
};

const render = async (cellarsFirst: boolean) => {
  await act(async () => {
    root.render(
      <ItemActionsProvider
        subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
        defaultBottle={null}
      >
        <YourBottles
          itemType="TEA"
          itemName="Sencha"
          bottles={[open]}
          hideCheckIn={cellarsFirst}
          cellarsFirst={cellarsFirst}
        />
      </ItemActionsProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

/** The block's parts in document order. */
const order = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-slot="your-bottles"] :is(h3, [data-slot="bottle-status"], [data-slot="bottle-level"], [data-slot="your-bottle"])',
    ),
  ].map((el) => (el.tagName === "H3" ? "heading" : (el.dataset.slot ?? "")));

describe("the search pane's bottle block (F-267)", () => {
  test("In your cellars and its rows come before the bottle state", async () => {
    await render(true);
    const heading = document.querySelector('[data-slot="your-bottles"] h3');
    assert.equal(heading?.textContent, "In your cellars");
    assert.deepEqual(order(), [
      "heading",
      "your-bottle",
      "bottle-status",
      "bottle-level",
    ]);
  });

  test("the item page keeps its order: the state, then the rows, no heading", async () => {
    await render(false);
    assert.deepEqual(order(), ["bottle-status", "bottle-level", "your-bottle"]);
  });
});
