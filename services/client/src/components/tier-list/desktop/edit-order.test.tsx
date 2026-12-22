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
const toasts: string[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => {
    toasts.push(message);
    return message;
  },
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
const { STATIC_BOARD_PARTS } = await import("../board-parts");
const { boardCollisions } = await import("../TierBoardDnd");
type BoardProps = ComponentProps<(typeof STATIC_BOARD_PARTS)["Board"]>;
/** The board's own drag handlers, driven here as dnd-kit drives them. */
let board: BoardProps | null = null;
mock.module("@/components/tier-list/TierBoardDnd", () => ({
  boardCollisions,
  DND_BOARD_PARTS: {
    ...STATIC_BOARD_PARTS,
    Board: (props: BoardProps) => {
      board = props;
      return <>{props.children}</>;
    },
  },
}));
const { TierListView } = await import("../TierListView");

import type { ComponentProps } from "react";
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
  toasts.length = 0;
  board = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((r) => setTimeout(r, 0));
const render = async (owner = true) => {
  await act(async () => {
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <TierListView
            tierListId="tl-1"
            items={ITEMS}
            isOwner={owner}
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

describe("dragging a row (LISTS-5, RESILIENCE-22)", () => {
  const over = (id: string) => ({ id, data: { current: undefined } }) as never;
  const active = (id: string) => ({ id }) as never;
  const drag = async (id: string, to: string) => {
    await act(async () => {
      board?.onDragStart({ active: active(id) } as never);
      await settle();
    });
    await act(async () => {
      board?.onDragOver({ active: active(id), over: over(to) } as never);
      await settle();
    });
    await act(async () => {
      board?.onDragEnd({ active: active(id), over: over(to) } as never);
      await settle();
    });
  };
  const ready = async (owner = true) => {
    await render(owner);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  };

  test("dropped on a band in the index, a row lands there and a toast says where", async () => {
    await ready();
    assert.ok(board, "the drag board never loaded");
    await drag("b", "index-5");
    assert.deepEqual(calls, ["reorder tl-1 5 b"]);
    assert.deepEqual(toasts, ["Moved to #1 · Outstanding"]);
  });

  test("dropped on its own band in the index, nothing is written", async () => {
    await ready();
    await drag("a", "index-4");
    assert.deepEqual(calls, []);
  });

  test("a reader's board has no drag to write with", async () => {
    await ready(false);
    if (board !== null) await drag("b", "index-5");
    assert.deepEqual(calls, []);
  });

  test("a screen reader hears names and ranks, never ids", async () => {
    await ready();
    const say = board?.announcements;
    assert.ok(say);
    assert.equal(
      say.onDragStart({ active: active("b") }),
      "Picked up Bar b, #2 in Very good.",
    );
    assert.equal(
      say.onDragOver({ active: active("b"), over: over("a") }),
      "Bar b, #1 in Very good.",
    );
    assert.equal(
      say.onDragEnd({ active: active("b"), over: over("a") }),
      "Bar b moved to #1 in Very good.",
    );
    assert.equal(
      say.onDragCancel({ active: active("b"), over: null }),
      "Move cancelled. Bar b stays where it was.",
    );
  });

  test("the pointer over the index means that band; elsewhere the index is never the nearest", () => {
    const box = (left: number, top: number, width = 100, height = 40) => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    });
    const target = (id: string, rect: ReturnType<typeof box>) => ({
      id,
      disabled: false,
      node: { current: { getBoundingClientRect: () => rect } },
    });
    const index = target("index-5", box(0, 0));
    const listed = target("row", box(200, 300));
    const at = (x: number, y: number) =>
      boardCollisions({
        active: active("b"),
        collisionRect: box(x, y),
        droppableRects: new Map([
          ["index-5", box(0, 0)],
          ["row", box(200, 300)],
        ]),
        droppableContainers: [index, listed],
        pointerCoordinates: { x, y },
      } as never).map((hit) => hit.id);
    assert.deepEqual(at(50, 20), ["index-5"]);
    assert.deepEqual(at(110, 20), ["row"]);
  });
});
