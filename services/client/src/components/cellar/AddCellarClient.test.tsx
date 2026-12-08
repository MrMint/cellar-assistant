/**
 * F-176: Make cellar from a cold `/cellars/add` lands on the new cellar. The
 * sheet's history entry is popped a tick after it closes (as a browser pops
 * it), so the replace to the new shelf must wait for that pop: made earlier,
 * it lands on the sheet's entry and is popped away with it, and you stay on
 * `/cellars/add`. The sheet is stubbed as an overlay layer, as
 * `ResponsiveDialog` is one, with a Make cellar that calls `onCreated`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { resetLayers, useOverlayLayer } = await import(
  "@/components/app/overlays/layers"
);

/** History index at each `router.replace`, and its href. */
const replaced: { href: string; at: number }[] = [];
let historyIndex = () => -1;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: (href: string) => replaced.push({ href, at: historyIndex() }),
    refresh: () => {},
    back: () => window.history.back(),
  }),
  usePathname: () => "/cellars/add",
}));

mock.module("@/components/cellar/CellarForm", () => ({
  useCloseToParent: () => () => {},
  NewCellarSheet: ({
    open,
    onOpenChange,
    onCreated,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCreated: (id: string) => void;
  }) => {
    useOverlayLayer(open, () => onOpenChange(false));
    return open ? (
      <button type="button" onClick={() => onCreated("c-new")}>
        Make cellar
      </button>
    ) : null;
  },
}));

const { AddCellarClient } = await import("./AddCellarClient");

/** A history whose Back pops a tick later, as a browser's does. */
const fakeHistory = () => {
  const entries: { state: unknown }[] = [{ state: null }];
  let index = 0;
  const h = window.history;
  const define = (name: string, value: unknown) =>
    Object.defineProperty(h, name, {
      configurable: true,
      writable: true,
      value,
    });
  Object.defineProperty(h, "state", {
    configurable: true,
    get: () => entries[index]?.state ?? null,
  });
  define("pushState", (state: unknown) => {
    entries.splice(index + 1);
    entries.push({ state });
    index += 1;
  });
  define("replaceState", (state: unknown) => {
    entries[index] = { state };
  });
  define("back", () => {
    setTimeout(() => {
      if (index === 0) return;
      index -= 1;
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, 1);
  });
  historyIndex = () => index;
  return {
    get index() {
      return index;
    },
  };
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  resetLayers();
  replaced.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

describe("AddCellarClient (F-176)", () => {
  test("Make cellar replaces the page's own entry with the new shelf", async () => {
    const history = fakeHistory();
    await act(async () => root.render(<AddCellarClient />));
    await settle();
    assert.equal(history.index, 1, "the open sheet has its entry");
    await act(async () => document.querySelector("button")?.click());
    // No "nothing replaced yet" check here: on a slow runner `act` can span
    // the settle timer and the fake Back, so the replace may already have
    // landed. The index below is the real check: a replace made straight
    // away lands on the sheet's entry (at: 1), not the page's (at: 0).
    await settle();
    assert.deepEqual(replaced, [{ href: "/cellars/c-new/items", at: 0 }]);
  });
});
