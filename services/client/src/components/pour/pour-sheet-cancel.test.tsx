/**
 * F-44: the Pour sheet ends in Cancel beside its primary, as Check in, New
 * list and Add a wine do. Cancel closes the sheet and writes nothing.
 *
 * urql and the router are stood in for; the sheet is the real one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
  }),
  usePathname: () => "/cellars/c1",
  useSearchParams: () => new URLSearchParams(),
}));

const writes: unknown[] = [];
const urql = await import("urql");
mock.module("urql", () => ({
  ...urql,
  useClient: () => ({ query: () => ({ toPromise: async () => ({}) }) }),
  useMutation: () => [
    {},
    async (variables: unknown) => {
      writes.push(variables);
      return { data: {} };
    },
  ],
  useQuery: () => [{ fetching: false, data: undefined }, () => {}],
}));

// A phone: no min-width query matches.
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

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { PourSheet } = await import("./PourSheet");

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  writes.length = 0;
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === name,
  );

describe("the Pour sheet's way out (F-44)", () => {
  test("Cancel sits beside Pour, closes the sheet and writes nothing", async () => {
    const changes: boolean[] = [];
    await act(async () => {
      root.render(
        <PourSheet
          open
          onOpenChange={(next) => changes.push(next)}
          bottle={{
            cellarId: "c1",
            cellarItemId: "b1",
            percentageRemaining: 60,
            openAt: "2026-10-01T00:00:00Z",
          }}
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
        />,
      );
      await new Promise((r) => setTimeout(r, 20));
    });
    const cancel = button("Cancel");
    assert.ok(cancel, "no Cancel in the Pour sheet");
    assert.ok(
      document.querySelector('[data-slot="pour-submit"]'),
      "no Pour button",
    );
    await act(async () => cancel.click());
    assert.deepEqual(changes, [false]);
    assert.equal(writes.length, 0);
  });
});
