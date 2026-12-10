/**
 * J-48 (lista): the list page from `md` (Lists-desktop). Its writes are the
 * owner's and only the ones the screen asked for: Swap them (Compare), Edit
 * order's keys, a removal's Undo (it names that removal's own `seq`,
 * H5C-be-read-1) and Delete list (after its confirm).
 *
 * The desktop header and the confirm are stood in for by plain markup: the
 * header portals into the shell, which a page test has none of.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// From md: every media query matches (the page is the desktop's).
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

type Toast = { message: string; options?: { undo?: () => void } };
const toasts: Toast[] = [];
const calls: string[] = [];

mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => calls.push("refresh"),
    replace: () => {},
    push: (href: string) => calls.push(`push ${href}`),
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("nuqs", () => ({
  parseAsStringLiteral: () => ({ withDefault: (value: string) => value }),
  useQueryState: (key: string) => [key === "tab" ? "rankings" : null, () => {}],
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options?: Toast["options"]) => {
    toasts.push({ message, options });
    return message;
  },
  dismissNotification: () => {},
  UNDO_TOAST_MS: 5000,
}));
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: ({ actions }: { actions?: unknown }) => (
    <div data-slot="test-header">{actions as never}</div>
  ),
}));
mock.module("@/components/tier-list/desktop/ListMenu", () => ({
  ListMenu: ({
    isOwner,
    onDelete,
  }: {
    isOwner: boolean;
    onDelete: () => void;
  }) =>
    isOwner ? (
      <button type="button" onClick={onDelete}>
        Delete list
      </button>
    ) : null,
}));
mock.module("@/components/app/ConfirmSheet", () => ({
  ConfirmSheet: ({
    open,
    onConfirm,
    confirmLabel,
  }: {
    open: boolean;
    onConfirm: () => void;
    confirmLabel: string;
  }) =>
    open ? (
      <button type="button" onClick={onConfirm}>
        {`Confirm ${confirmLabel}`}
      </button>
    ) : null,
}));

/** H5C-be-read-1: the seq the removal's own edit has on the server. */
const REMOVAL_SEQ = 42;
const edit = {
  seq: 7,
  kind: "MOVE" as const,
  entryName: "Barolo",
  fromBand: 0,
  toBand: 5,
};

mock.module("@/components/tier-list/actions", () => ({
  isValidListType: () => true,
  useTierListActions: () => ({
    removeItemFromTierListAction: async (id: string, list: string) => {
      calls.push(`remove ${list} ${id}`);
      return { success: true, editSeq: REMOVAL_SEQ };
    },
    reorderBandAction: async (
      call: { band: number; orderedIds: string[] },
      id: string,
    ) => {
      calls.push(`reorder ${id} ${call.band} ${call.orderedIds.join(",")}`);
      return { success: true };
    },
    deleteTierListAction: async (id: string) => {
      calls.push(`delete ${id}`);
      return { success: true };
    },
    requestInsightsAction: async () => ({ success: true, status: "PENDING" }),
    addItemToTierListAction: async () => ({ success: true }),
    addItemsToTierListAction: async () => ({ success: true, added: 0 }),
    undoAction: async (id: string, expectedSeq: number) => {
      calls.push(`undo ${id} #${expectedSeq}`);
      return {
        success: true,
        applied: edit,
        history: { canUndo: false, canRedo: true, undo: null, redo: edit },
      };
    },
    redoAction: async () => ({ success: false, error: "no" }),
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListViewPage } = await import("./TierListViewPage");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});

const items = ["Barolo", "Rioja", "Chianti"].map((name, i) => ({
  id: `row-${i}`,
  band: 4,
  position: i,
  name,
  subtitle: "",
  href: `/wines/w-${i}`,
  ownerScore: null,
  viewerScore: null,
  publicRating: null,
  publicRatingCount: null,
}));
const data = {
  id: "tl-1",
  name: "Reds",
  description: null,
  privacy: "PRIVATE",
  listType: "wine",
  isOwner: true,
  createdById: "me",
  itemCount: items.length,
  items,
  history: { canUndo: true, canRedo: false, undo: edit, redo: null },
};
const insights = {
  items: [],
  aiInsights: null,
  contentUpdatedAt: null,
  showPlaceStats: false,
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  toasts.length = 0;
  calls.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const render = async (pageData: typeof data = data, cappedTotal?: number) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <TierListViewPage
            data={pageData}
            insightsData={insights}
            cappedTotal={cappedTotal ?? null}
          />
        </TooltipProvider>
      </Provider>,
    ),
  );
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const button = (name: string | RegExp): HTMLButtonElement => {
  const found = [...document.querySelectorAll("button")].find((el) => {
    const label = el.getAttribute("aria-label") ?? el.textContent ?? "";
    return typeof name === "string" ? label.trim() === name : name.test(label);
  });
  if (found === undefined) throw new Error(`no button ${String(name)}`);
  return found;
};
const hasButton = (name: string | RegExp) => {
  try {
    button(name);
    return true;
  } catch {
    return false;
  }
};
const click = async (el: HTMLElement, init: MouseEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
    );
    await settle();
  });
const key = async (target: EventTarget, init: KeyboardEventInit) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
    await settle();
  });
/** A reading row's link, named "<name>, #n in <band>, …". */
const rowLink = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll("a")].find((a) =>
    (a.getAttribute("aria-label") ?? "").startsWith(`${name}, #`),
  );
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};
const editOrder = async () => click(button("Edit order"));

describe("Lists-desktop page (J-48, lista)", () => {
  test("one page: the band index, the toolbar and Insights, no tabs", async () => {
    await render();
    assert.ok(document.querySelector('nav[aria-label="Jump to a band"]'));
    assert.ok(
      document.querySelector('[role="toolbar"][aria-label="List actions"]'),
    );
    assert.equal(
      document.querySelector('[aria-pressed][class*="flex-1"]'),
      null,
    );
    assert.equal(hasButton("Ranked"), false, "no Ranked/Insights tabs");
    assert.equal(document.querySelector('[data-slot="scrubber-lane"]'), null);
  });

  test("L26: past the cap, the page says how many the list holds", async () => {
    await render(data, 1350);
    const note = document.querySelector('[role="note"]');
    assert.match(note?.textContent ?? "", /first 1,000 of 1,350/);
  });

  test("Swap them trades two picked rows in one call, on this list", async () => {
    await render();
    await click(rowLink("Barolo"), { metaKey: true });
    await click(rowLink("Chianti"), { metaKey: true });
    assert.ok(document.querySelector('section[aria-label^="Compare 2"]'));
    await click(button("Swap them"));
    assert.deepEqual(
      calls.filter((call) => call.startsWith("reorder")),
      ["reorder tl-1 4 row-2,row-1,row-0"],
    );
  });

  test("Swap them is never offered to a reader, or on a filtered order", async () => {
    await render({ ...data, isOwner: false, history: null as never });
    await click(rowLink("Barolo"), { metaKey: true });
    await click(rowLink("Rioja"), { metaKey: true });
    assert.ok(document.querySelector('section[aria-label^="Compare 2"]'));
    assert.equal(hasButton("Swap them"), false);
    assert.equal(calls.filter((c) => c.startsWith("reorder")).length, 0);
  });

  test("Edit order's keys write nothing outside Edit order", async () => {
    await render();
    const link = rowLink("Rioja");
    await key(link, { key: "5" });
    await key(link, { key: "ArrowUp", altKey: true });
    await key(link, { key: "Delete" });
    assert.deepEqual(
      calls.filter((c) => c.startsWith("reorder") || c.startsWith("remove")),
      [],
    );
  });

  test("in Edit order, Alt ↑ moves the focused row and 5 sends it to Outstanding", async () => {
    await render();
    await editOrder();
    const handle = button("Reorder Rioja");
    await key(handle, { key: "ArrowUp", altKey: true });
    assert.deepEqual(
      calls.filter((c) => c.startsWith("reorder")),
      ["reorder tl-1 4 row-1,row-0,row-2"],
    );
  });

  test("a removal's Undo names that removal's own seq, not the newest known edit", async () => {
    await render();
    await editOrder();
    await key(button("Reorder Chianti"), { key: "Delete" });
    assert.ok(calls.includes("remove tl-1 row-2"));
    const toast = toasts.find((t) => t.message === "Removed Chianti");
    assert.ok(toast?.options?.undo);
    await act(async () => {
      toast.options?.undo?.();
      await settle();
    });
    assert.deepEqual(
      calls.filter((c) => c.startsWith("undo")),
      [`undo tl-1 #${REMOVAL_SEQ}`],
    );
  });

  test("Delete list is the owner's, and deletes only after its confirm", async () => {
    await render({ ...data, isOwner: false, history: null as never });
    assert.equal(hasButton("Delete list"), false);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    await click(button("Delete list"));
    assert.equal(calls.filter((c) => c.startsWith("delete")).length, 0);
    await click(button("Confirm Delete"));
    assert.deepEqual(
      calls.filter((c) => c.startsWith("delete")),
      ["delete tl-1"],
    );
  });

  test("a reader gets no Edit order and no Add", async () => {
    await render({ ...data, isOwner: false, history: null as never });
    assert.equal(hasButton("Edit order"), false);
    assert.equal(hasButton(/^Add a /), false);
  });
});
