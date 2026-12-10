/**
 * Lists-desktop Edit order (DSB-68) in a DOM, the board alone with a stub of
 * the page's desk: J/K pick a row so Alt ↑/↓ have one to move (F-99), and
 * the band index only moves the picked row where it says so (F-97, C-ml-3).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

window.matchMedia = ((query: string) => ({
  matches: true,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const calls: string[] = [];

mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {},
    replace: () => {},
    push: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => message,
  dismissNotification: () => {},
  UNDO_TOAST_MS: 5000,
}));
mock.module("@/components/tier-list/actions", () => ({
  isValidListType: () => true,
  useTierListActions: () => ({
    removeItemFromTierListAction: async (id: string) => {
      calls.push(`remove ${id}`);
      return { success: true, editSeq: 1 };
    },
    reorderBandAction: async (
      call: { band: number; orderedIds: string[] },
      list: string,
    ) => {
      calls.push(`reorder ${list} ${call.band} ${call.orderedIds.join(",")}`);
      return { success: true };
    },
  }),
}));

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListView } = await import("../TierListView");

import type { TierListDesk } from "../TierListView";
import type { TierListItemDisplay } from "../types";

const entry = (id: string, band: number, position: number) =>
  ({
    id,
    band,
    position,
    name: `Bar ${id}`,
    subtitle: "",
    href: `/places/p-${id}`,
    ownerScore: null,
    viewerScore: null,
    publicRating: null,
    publicRatingCount: null,
    location: null,
  }) satisfies TierListItemDisplay;
const ITEMS = [entry("a", 4, 0), entry("b", 4, 1), entry("c", 4, 2)];

const desk: TierListDesk = {
  rowProps: () => ({}),
  picks: new Set(),
  onPickRow: () => {},
  onRows: () => {},
};
const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [fetchExchange],
  fetch: () => new Promise<Response>(() => {}),
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  calls.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((r) => setTimeout(r, 0));
const render = async () => {
  await act(async () => {
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <TierListView
            tierListId="tl-1"
            items={ITEMS}
            isOwner
            arranging
            listType="place"
            desktop={desk}
          />
        </TooltipProvider>
      </Provider>,
    );
    await settle();
  });
};
const press = async (init: KeyboardEventInit) => {
  await act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
    await settle();
  });
};
const pickButton = (name: string) => {
  const found = [
    ...document.querySelectorAll<HTMLElement>("button[aria-pressed]"),
  ].find((b) => b.textContent === name);
  assert.ok(found, `no pick button for ${name}`);
  return found;
};
const bandButton = (band: number) => {
  const found = document.querySelector<HTMLElement>(
    `nav[aria-label="Jump to a band"] button[data-band="${band}"]`,
  );
  assert.ok(found, `no band ${band} in the index`);
  return found;
};

describe("Edit order on desktop", () => {
  test("J picks the first row and K the one before; Alt ↓ then moves it (F-99)", async () => {
    await render();
    await press({ key: "j" });
    assert.equal(pickButton("Bar a").getAttribute("aria-pressed"), "true");
    await press({ key: "j" });
    assert.equal(pickButton("Bar b").getAttribute("aria-pressed"), "true");
    assert.equal(pickButton("Bar a").getAttribute("aria-pressed"), "false");
    await press({ key: "k" });
    assert.equal(pickButton("Bar a").getAttribute("aria-pressed"), "true");
    await press({ key: "ArrowDown", altKey: true });
    assert.deepEqual(calls, ["reorder tl-1 4 b,a,c"]);
  });

  test("with nothing picked a band only jumps; with a row picked it says it moves it (F-97)", async () => {
    await render();
    const before = bandButton(5);
    assert.match(
      before.getAttribute("aria-label") ?? "",
      /^Jump to Outstanding/,
    );
    await act(async () => {
      before.click();
      await settle();
    });
    assert.deepEqual(calls, [], "a jump moves nothing");

    await press({ key: "j" });
    const named = bandButton(5);
    assert.match(
      named.getAttribute("aria-label") ?? "",
      /^Move Bar a to Outstanding/,
    );
    const nav = document.querySelector('nav[aria-label="Jump to a band"]');
    assert.ok(nav?.textContent?.includes("Move Bar a to"));
    await act(async () => {
      named.click();
      await settle();
    });
    assert.deepEqual(calls, ["reorder tl-1 5 a"]);
  });
});
