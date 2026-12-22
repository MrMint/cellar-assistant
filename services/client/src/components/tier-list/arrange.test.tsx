/**
 * X23 / D4 in a DOM: Edit order (in Arrange's sheet, LST-26) replaces the
 * padlock, a removal lands at once with Undo in its toast, and the edit
 * bar's Undo / Redo step the list's
 * server-side history and say what they did. The server is stood in for at
 * `useTierListActions`; the board is the real one (dnd-kit included).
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
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

type Toast = {
  message: string;
  options?: {
    undo?: () => void;
    actionLabel?: string;
    actionAriaLabel?: string;
    keepOnAction?: boolean;
    tone?: string;
  };
};
const toasts: Toast[] = [];
const calls: string[] = [];
/** H5-131: the row each reorder says it moved. */
const movedIds: (string | undefined)[] = [];

/** What the next `requestInsightsAction` answers (the panel tests set it). */
let insightsAnswer:
  | { success: true; status: string }
  | {
      success: false;
      failure: { code: string; reason: string | null; retryAt: string | null };
    } = { success: true, status: "PENDING" };

const edit = {
  seq: 7,
  kind: "MOVE" as const,
  entryName: "Barolo",
  fromBand: 0,
  toBand: 5,
};

mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => calls.push("refresh"),
    replace: () => {},
    push: () => {},
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
/** Another device edited the list first, so an Undo is refused. */
let undoRefused = false;
/** H5-92: what `?add=` holds; the page clears it once read. */
let addParam: string | null = null;
/** The page's `?tab=` (H5-73's tests open Insights), and the tabs it set. */
let tabValue = "rankings";
const tabSets: string[] = [];
mock.module("nuqs", () => ({
  parseAsStringLiteral: () => ({ withDefault: (value: string) => value }),
  useQueryState: (key: string) => [
    key === "tab" ? tabValue : key === "add" ? addParam : null,
    (value: string | null) => {
      if (key === "add") addParam = value;
      else if (key === "tab" && value !== null) tabSets.push(value);
    },
  ],
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options?: Toast["options"]) => {
    toasts.push({ message, options });
    return message;
  },
  dismissNotification: () => {},
  UNDO_TOAST_MS: 5000,
}));
/** The `seq` a move answers with; null for one that moved nothing. */
let moveSeq: number | null = 8;
mock.module("@/components/tier-list/actions", () => ({
  isValidListType: () => true,
  useTierListActions: () => ({
    removeItemFromTierListAction: async (id: string) => {
      calls.push(`remove ${id}`);
      return { success: true, editSeq: 8 };
    },
    reorderBandAction: async (
      call: { band: number; orderedIds: string[]; movedId?: string },
      id: string,
    ) => {
      calls.push(`reorder ${id} ${call.band} ${call.orderedIds.join(",")}`);
      movedIds.push(call.movedId);
      return { success: true, editSeq: moveSeq };
    },
    requestInsightsAction: async (id: string) => {
      calls.push(`insights ${id}`);
      return insightsAnswer;
    },
    addItemToTierListAction: async () => ({ success: true }),
    undoAction: async (id: string, expectedSeq: number) => {
      calls.push(`undo ${id} #${expectedSeq}`);
      if (undoRefused) {
        return { success: false, error: "Changed elsewhere.", moved: true };
      }
      return {
        success: true,
        applied: edit,
        history: { canUndo: false, canRedo: true, undo: null, redo: edit },
      };
    },
    redoAction: async (id: string, expectedSeq: number) => {
      calls.push(`redo ${id} #${expectedSeq}`);
      return {
        success: true,
        applied: edit,
        history: { canUndo: true, canRedo: false, undo: edit, redo: null },
      };
    },
  }),
}));

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListViewPage } = await import("./TierListViewPage");
const { KEEP_IN_VIEW_GAP, keepRowInView, MOVE_TOAST_PX } =
  await import("./keep-in-view");
const { TierListInsightsPanel } =
  await import("./insights/TierListInsightsPanel");

/** LISTS-10: what the list's add suggestions answer; null never answers. */
let suggestions: unknown = null;
const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [fetchExchange],
  fetch: (async (url: unknown, init?: { body?: unknown }) =>
    suggestions !== null &&
    `${String(url)}${String(init?.body)}`.includes("TierListAddSuggestions")
      ? new Response(JSON.stringify({ data: suggestions }), {
          headers: { "content-type": "application/json" },
        })
      : new Promise<Response>(() => {})) as typeof fetch,
});
const suggested = (section: string, id: string, name: string) => ({
  cursor: id,
  node: {
    section,
    entryType: "ITEM",
    myScore: null,
    cellarName: section === "IN_CELLARS" ? "Garage" : null,
    bottleCount: 1,
    logCount: 1,
    lastTastedAt: null,
    friendBand: null,
    friendCount: null,
    friend: null,
    place: null,
    item: {
      __typename: "ItemCard",
      id,
      type: "WINE",
      name,
      brandName: null,
      vintage: null,
      displayImage: null,
    },
  },
});

const items = ["Barolo", "Rioja", "Chianti"].map((name, i) => ({
  id: `row-${i}`,
  band: i === 0 ? 5 : 3,
  position: i === 0 ? 0 : i - 1,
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
  tabValue = "rankings";
  tabSets.length = 0;
  toasts.length = 0;
  calls.length = 0;
  movedIds.length = 0;
  addParam = null;
  suggestions = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const render = async (pageData: typeof data = data) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <TierListViewPage data={pageData} insightsData={insights} />
        </TooltipProvider>
      </Provider>,
    ),
  );
};

const button = (name: string | RegExp): HTMLButtonElement => {
  const found = [...document.querySelectorAll("button")].find((el) => {
    const label = el.getAttribute("aria-label") ?? el.textContent ?? "";
    return typeof name === "string" ? label.trim() === name : name.test(label);
  });
  if (found === undefined) throw new Error(`no button ${String(name)}`);
  return found;
};

const click = async (el: HTMLElement) => {
  await act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 0));
  });
};

/** A row's pick button, named "<name>, #n in <band>, …, tap to pick up". */
const row = (name: string) => button(new RegExp(`^${name}, #\\d+ in `));

/** LST-26: Edit order is reached through Arrange's sheet. */
const editOrder = async () => {
  await click(button(/^Arrange: /));
  await click(button("Edit order"));
};

/** ⌘Z (⇧⌘Z with `shiftKey`). */
const pressZ = async (shiftKey = false) =>
  act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", metaKey: true, shiftKey }),
    );
    await new Promise((r) => setTimeout(r, 0));
  });

/** A move made in an Edit order session, as the refresh names it. */
const move = {
  seq: 8,
  kind: "MOVE" as const,
  entryName: "Rioja",
  fromBand: 3,
  toBand: 4,
};

/** The edit bar, while the owner is arranging. */
const editBar = () =>
  document.querySelector('[role="region"][aria-label="Rearranging"]');

/** Arrange's removal: pick the row, Move to band…, Remove from list. */
const remove = async (name: string) => {
  await click(row(name));
  await click(button("Move to band…"));
  await click(button("Remove from list"));
};

describe("Arrange (X23 / D4)", () => {
  const moveRioja = async () => {
    await click(row("Rioja"));
    await click(button("Move up one"));
  };

  test("read-only until Arrange — even with the old lock set — and Done ends it", async () => {
    await render();
    assert.equal(document.querySelector('[aria-label^="Remove "]'), null);
    assert.equal(editBar(), null);
    // The dock reads, it never writes: Filter and Add, no moves.
    assert.ok(
      document.querySelector('[role="toolbar"][aria-label="List actions"]'),
    );
    assert.throws(() => button("Edit order"), "Edit order sits in Arrange");

    await editOrder();
    assert.ok(editBar());
    // The dock gives way to the edit bar.
    assert.equal(document.querySelector('[aria-label="List actions"]'), null);
    assert.ok(button("Reorder Rioja"));
    assert.ok(button("Add a wine"));
    assert.throws(() => button("Move up one"), "nothing picked yet");
    assert.match(
      editBar()?.textContent ?? "",
      /Drag ≡ or tap a wine to move it/,
    );

    await click(row("Rioja"));
    assert.ok(button("Move up one"));
    assert.throws(() => button("Add a wine"), "a pick swaps Add for the moves");

    await click(button("Done"));
    assert.equal(editBar(), null);
    assert.equal(document.querySelector('[aria-label^="Reorder "]'), null);
  });

  test("LISTS-14 / FR-8: the bar's Undo and Redo step only this session's moves", async () => {
    // The list's history already holds an edit (#7) from before.
    await render();
    await editOrder();
    assert.equal(button(/^Undo/).disabled, true, "nothing to undo yet");
    assert.equal(button(/^Redo/).disabled, true, "nothing to redo yet");
    await moveRioja();
    await render({ ...data, history: { ...data.history, undo: move } });
    assert.ok(button("Undo: moved Rioja to Very good"));
    await click(button(/^Undo/));
    assert.deepEqual(calls.slice(2), ["undo tl-1 #8", "refresh"]);
  });

  test("V3-2: another window's newer move is never named or taken by Undo, which says why", async () => {
    await render();
    await editOrder();
    await moveRioja();
    const theirs = { ...edit, seq: move.seq + 1, entryName: "Chianti" };
    await render({ ...data, history: { ...data.history, undo: theirs } });
    assert.equal(
      button(/^Undo/).getAttribute("aria-label"),
      "Undo",
      "their move is not what this button takes back",
    );
    undoRefused = true;
    try {
      await click(button(/^Undo/));
    } finally {
      undoRefused = false;
    }
    assert.deepEqual(calls.slice(2), ["undo tl-1 #8", "refresh"]);
    assert.equal(toasts.at(-1)?.message, "Changed elsewhere.");
    // Moving it back by hand is this session's own newest edit again.
    moveSeq = 10;
    try {
      await click(button("Move up one"));
    } finally {
      moveSeq = 8;
    }
    await render({
      ...data,
      history: { ...data.history, undo: { ...move, seq: 10 } },
    });
    await click(button(/^Undo/));
    assert.equal(calls.at(-2), "undo tl-1 #10");
  });

  test("V3-2: another window's move alone leaves Undo with nothing", async () => {
    await render();
    await editOrder();
    const theirs = { ...edit, seq: move.seq };
    await render({ ...data, history: { ...data.history, undo: theirs } });
    assert.equal(button(/^Undo/).disabled, true);
    await pressZ();
    assert.deepEqual(calls, []);
  });

  test("FR-8: ⌘Z in a fresh Edit order takes nothing back", async () => {
    await render();
    await editOrder();
    await pressZ();
    assert.deepEqual(calls, [], "⌘Z reaches nothing made before the session");
  });

  test("a move made in Edit order: ⌘Z takes it back by its seq, and the toast offers Redo", async () => {
    await render();
    await editOrder();
    await click(row("Rioja"));
    await click(button("Move up one"));
    assert.deepEqual(calls, ["reorder tl-1 4 row-1", "refresh"]);
    // The refresh names the move (#8), newer than the session's start.
    await render({ ...data, history: { ...data.history, undo: move } });
    await pressZ();
    // It names the edit (D4 + wave B: expectedSeq), so a newer edit from
    // another tab can never be the one taken back.
    assert.deepEqual(calls.slice(2), ["undo tl-1 #8", "refresh"]);
    assert.equal(toasts.at(-1)?.options?.actionLabel, "Redo");
    // The step's toast says the row it put back, and its Redo names it too
    // (the mocked undo answers with its own edit, Barolo's).
    assert.equal(toasts.at(-1)?.message, "Moved Barolo back to Unrated");
    assert.equal(
      toasts.at(-1)?.options?.actionAriaLabel,
      "Redo: moved Barolo to Outstanding",
    );
    assert.equal(toasts.at(-1)?.options?.keepOnAction, true);
    await act(async () => {
      toasts.at(-1)?.options?.undo?.();
      await new Promise((r) => setTimeout(r, 0));
    });
    assert.deepEqual(calls.slice(4), [`redo tl-1 #${edit.seq}`, "refresh"]);
  });

  test("H-29: a move's Undo names that move, not what another device put on top", async () => {
    const theirs = { ...edit, seq: move.seq + 1 };
    await render();
    await editOrder();
    await click(row("Rioja"));
    await click(button("Move up one"));
    const undoMove = toasts.at(-1)?.options?.undo;
    assert.ok(undoMove);
    // The bar's Undo, before the refresh has named anything.
    await click(button(/^Undo/));
    assert.deepEqual(calls.slice(2), ["undo tl-1 #8", "refresh"]);
    // The refresh brings another device's edit on top of the move.
    await render({ ...data, history: { ...data.history, undo: theirs } });
    await act(async () => {
      undoMove();
      await new Promise((r) => setTimeout(r, 0));
    });
    assert.deepEqual(calls.slice(4), ["undo tl-1 #8", "refresh"]);
  });

  test("H-29: a move that moved nothing offers no Undo", async () => {
    await render();
    await editOrder();
    await click(row("Rioja"));
    moveSeq = null;
    try {
      await click(button("Move up one"));
    } finally {
      moveSeq = 8;
    }
    assert.match(toasts.at(-1)?.message ?? "", /^(Moved to|New) #/);
    assert.equal(toasts.at(-1)?.options?.undo, undefined);
  });

  test("F-220 (V2-fid-30): Filter ends in a solid Show n, before a pick and after", async () => {
    await render();
    await click(button("Filter"));
    const sheet = document.querySelector('[role="dialog"]');
    assert.ok(sheet, "the Filter sheet opens");
    const before = button(/^Show \d+ /);
    assert.equal(before.getAttribute("data-variant"), "default");
    assert.throws(() => button("Done"), "no outlined Done");
    const chip = sheet.querySelector<HTMLButtonElement>(
      'fieldset button[aria-pressed="false"]',
    );
    assert.ok(chip, "the sheet offers a chip");
    await click(chip);
    const show = button(/^Show \d+ /);
    assert.equal(show.getAttribute("data-variant"), "default");
  });

  test("H5-92: ?add=1 opens the add sheet, once", async () => {
    addParam = "1";
    await render();
    assert.ok(
      document.querySelector('[role="dialog"]'),
      "the add sheet did not open",
    );
    assert.equal(addParam, null, "the parameter is cleared");
  });

  test("F-92: / opens this list's search, and the app's own keys never see it", async () => {
    await render();
    const reached: string[] = [];
    const appKeys = (event: KeyboardEvent) => reached.push(event.key);
    document.addEventListener("keydown", appKeys);
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "/", bubbles: true }),
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    document.removeEventListener("keydown", appKeys);
    assert.ok(document.querySelector('input[aria-label="Search this list"]'));
    assert.deepEqual(reached, []);
  });

  test("a removal lands at once, and its toast's Undo steps the history", async () => {
    await render({
      ...data,
      history: { canUndo: false, canRedo: false, undo: null, redo: null },
    });
    await editOrder();

    await remove("Rioja");
    assert.deepEqual(calls, ["remove row-1", "refresh"]);
    assert.equal(document.body.textContent?.includes("Rioja"), false);
    assert.equal(toasts.at(-1)?.message, "Removed Rioja");
    assert.equal(
      toasts.at(-1)?.options?.actionAriaLabel,
      "Undo removing Rioja",
    );

    // Tapped before the refresh: it names the removal by its own seq.
    await act(async () => {
      toasts.at(-1)?.options?.undo?.();
      await new Promise((r) => setTimeout(r, 0));
    });
    assert.deepEqual(calls.slice(2), ["undo tl-1 #8", "refresh"]);
  });

  test("a removal's Undo refused elsewhere says so", async () => {
    await render();
    await editOrder();
    await remove("Rioja");
    undoRefused = true;
    try {
      await act(async () => {
        toasts.at(-1)?.options?.undo?.();
        await new Promise((r) => setTimeout(r, 0));
      });
    } finally {
      undoRefused = false;
    }
    assert.deepEqual(calls.slice(2), ["undo tl-1 #8", "refresh"]);
    assert.equal(toasts.at(-1)?.message, "Changed elsewhere.");
    assert.equal(toasts.at(-1)?.options?.tone, "error");
  });

  test("⌘Z while arranging is Undo of this session's edit; outside Arrange it does nothing", async () => {
    await render({ ...data, history: { ...data.history, undo: move } });
    await pressZ();
    assert.deepEqual(calls, []);
    await editOrder();
    await pressZ();
    assert.deepEqual(calls, [], "#8 was made before the session");
    moveSeq = 9;
    try {
      await moveRioja();
    } finally {
      moveSeq = 8;
    }
    await pressZ();
    assert.deepEqual(calls.slice(2), ["undo tl-1 #9", "refresh"]);
  });

  test("LISTS-10: the tasted way in is there only with something in it, and opens on that", async () => {
    await render({ ...data, items: [], itemCount: 0 });
    // Nothing to put in order: no Arrange, and the empty state's two Adds.
    assert.throws(() => button(/^Arrange: /));
    assert.ok(button("Add a wine"));
    assert.throws(() => button("Add from what you’ve tasted"));

    await act(async () => root.unmount());
    root = createRoot(container);
    suggestions = {
      tierList: {
        __typename: "TierList",
        id: "tl-1",
        addSuggestions: {
          edges: [
            suggested("IN_CELLARS", "w-1", "Cellared"),
            suggested("TASTED", "w-2", "Tasted"),
          ],
        },
      },
    };
    await render({ ...data, items: [], itemCount: 0 });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const sections = () =>
      [...document.querySelectorAll('[role="dialog"] h3')].map(
        (h) => h.textContent,
      );
    await click(button("Add from what you’ve tasted"));
    assert.deepEqual(sections(), ["Tasted, not ranked", "In your cellars"]);
  });

  test("SPEC 16/17: a dock move is one band order, its rank said once, and #1 is New #1", async () => {
    await render();
    await editOrder();
    await click(row("Rioja"));
    assert.match(document.body.textContent ?? "", /#2 · Rioja · Good/);
    // Rioja tops Good: up crosses into the band above, even an empty one.
    await click(button("Move up one"));
    assert.deepEqual(calls, ["reorder tl-1 4 row-1", "refresh"]);
    assert.equal(toasts.at(-1)?.message, "Moved to #2 · Very good");
    assert.ok(toasts.at(-1)?.options?.undo, "the move's toast offers Undo");
    // FR-8 / F-195: the board's words stay; the Undo's name says the row,
    // and the toast stays up for the step's outcome (with Redo).
    assert.equal(toasts.at(-1)?.options?.actionAriaLabel, "Undo moving Rioja");
    assert.equal(toasts.at(-1)?.options?.keepOnAction, true);
    // …then the end of Outstanding, after Barolo…
    await click(button("Move up one"));
    assert.deepEqual(calls.slice(2), ["reorder tl-1 5 row-0,row-1", "refresh"]);
    assert.equal(toasts.at(-1)?.message, "Moved to #2 · Outstanding");
    // …then past it: the owner's new #1.
    await click(button("Move up one"));
    assert.deepEqual(calls.slice(4), ["reorder tl-1 5 row-1,row-0", "refresh"]);
    assert.equal(toasts.at(-1)?.message, "New #1 · Rioja");
    // Already #1: nothing above it, nothing sent.
    await click(button("Move up one"));
    assert.equal(calls.length, 6);
    // H5-131: every move names the row it moved, so the history's Undo
    // names Rioja even for the swap with Barolo (which reads as either).
    assert.deepEqual(movedIds, ["row-1", "row-1", "row-1"]);
  });

  test("F-176: an Unrated row's Move to band… opens the bands and moves it", async () => {
    const unrated = {
      ...data,
      items: [
        ...data.items,
        { ...items[1], id: "row-u", name: "Gamay", band: 0, position: 0 },
      ],
    };
    await render(unrated);
    await editOrder();
    await click(row("Gamay"));
    await click(button("Move to band…"));
    const bands = document.querySelector(
      '[role="radiogroup"][aria-label="Band"]',
    );
    assert.ok(bands, "Move to band… opened nothing for an Unrated row");
    assert.match(document.body.textContent ?? "", /#4 · Unrated · Reds/);
    const good = [...(bands?.querySelectorAll('[role="radio"]') ?? [])].find(
      (el) =>
        el.textContent?.includes("Good") && !el.textContent.includes("Very"),
    ) as HTMLElement | undefined;
    assert.ok(good);
    assert.equal(good?.getAttribute("aria-checked"), "false");
    await click(good as HTMLElement);
    assert.deepEqual(calls, ["reorder tl-1 3 row-1,row-2,row-u", "refresh"]);
  });

  test("F-176: an Unrated row can be removed from the band sheet", async () => {
    await render({
      ...data,
      items: [
        ...data.items,
        { ...items[1], id: "row-u", name: "Gamay", band: 0, position: 0 },
      ],
    });
    await editOrder();
    await remove("Gamay");
    assert.deepEqual(calls, ["remove row-u", "refresh"]);
  });

  test("a stranger's list is never written: no pick, no move, no removal", async () => {
    await render({ ...data, isOwner: false, history: null });
    for (const name of [
      "Move up one",
      "Move to band…",
      "Reorder Rioja",
      "Edit order",
    ]) {
      assert.throws(() => button(name), `${name} on a list you don't own`);
    }
    assert.throws(() => row("Rioja"), "a row is no pick button here");
    // A row is a link to the entry, never a pick.
    const link = [...document.querySelectorAll("a")].find((a) =>
      a.getAttribute("aria-label")?.startsWith("Rioja, #2 in Good"),
    );
    assert.equal(link?.getAttribute("href"), "/wines/w-1");
    assert.deepEqual(calls, []);
  });

  test("a friend's list: no Arrange at all", async () => {
    await render({ ...data, isOwner: false, history: null });
    await click(button(/^Arrange: /));
    assert.throws(() => button("Edit order"));
    assert.throws(() => button("Add a wine"));
  });
});

describe("Share and Details open L2's sheets (F-22 / H-33)", () => {
  const dialogTitled = (title: string) =>
    [...document.querySelectorAll('[role="dialog"]')].find((el) =>
      [...el.querySelectorAll("h2")].some((h) => h.textContent === title),
    );

  const more = () => click(button(/^More for this list: /));

  test("Share opens the share sheet, not a copied link", async () => {
    await render({ ...data, privacy: "FRIENDS" });
    await more();
    await click(button("Share"));
    assert.ok(dialogTitled("Share"), "no Share sheet");
    assert.equal(
      toasts.length,
      0,
      "a toast instead of the sheet: the link was copied",
    );
  });

  test("LISTS-13: Edit order is in the ⋯ menu too, and only the owner's", async () => {
    await render();
    await more();
    await click(button("Edit order"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    assert.ok(editBar(), "Edit order opened");

    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ ...data, privacy: "PUBLIC", isOwner: false });
    await more();
    assert.throws(() => button("Edit order"), "a reader is never offered it");
  });

  test("LISTS-8: the ⋯ menu is closed when the page comes back from the map", async () => {
    const page = (mode: "visible" | "hidden") =>
      act(async () => {
        root.render(
          <Provider value={client}>
            <TooltipProvider>
              <Activity mode={mode}>
                <TierListViewPage data={data} insightsData={insights} />
              </Activity>
            </TooltipProvider>
          </Provider>,
        );
        await new Promise((r) => setTimeout(r, 0));
      });
    await page("visible");
    await more();
    assert.ok(button("Share"));
    // Its Show on the map row navigates: the router hides this page.
    await page("hidden");
    await page("visible");
    assert.throws(() => button("Share"), "the menu was still open");
  });

  test("Details opens the details sheet on the page, with the list's values", async () => {
    await render();
    await more();
    await click(button(/^Details/));
    const sheet = dialogTitled("List details");
    assert.ok(sheet, "no List details sheet");
    const name = sheet.querySelector("input");
    assert.equal(name?.value, "Reds");
  });

  test("a friend's list has Share but never Details", async () => {
    await render({
      ...data,
      privacy: "FRIENDS",
      isOwner: false,
      history: null,
    });
    await more();
    assert.ok(button("Share"));
    assert.throws(() => button(/^Details/));
  });
});

describe("Insights writes itself on first open (L12, MC-quota)", () => {
  const entries = ["Barolo", "Rioja", "Chianti"].map((name, i) => ({
    id: `row-${i}`,
    band: 4,
    name,
    countryCode: null,
    region: null,
    primaryCategory: null,
  }));
  const idle = {
    items: entries,
    aiInsights: null,
    contentUpdatedAt: null,
    status: "IDLE" as const,
    failureReason: null,
    retryAt: null,
    showPlaceStats: false,
  };
  const renderPanel = async (
    over: Partial<typeof idle> = {},
    isOwner = true,
  ) => {
    await act(async () =>
      root.render(
        <Provider value={client}>
          <TooltipProvider>
            <TierListInsightsPanel
              insights={{ ...idle, ...over }}
              grounded={{ tierListId: "tl-1", isOwner }}
              noun="wines"
            />
          </TooltipProvider>
        </Provider>,
      ),
    );
    await act(async () => new Promise((r) => setTimeout(r, 0)));
  };

  test("the owner's IDLE list of 3 asks once, and shows the working card", async () => {
    insightsAnswer = { success: true, status: "PENDING" };
    await renderPanel();
    assert.deepEqual(
      calls.filter((c) => c.startsWith("insights")),
      ["insights tl-1"],
    );
    assert.ok(document.querySelector('[aria-label="Writing insights"]'));
    assert.match(document.body.textContent ?? "", /Reading 3 wines/);
    // A re-render (the refresh landing still IDLE) never asks twice.
    await renderPanel();
    assert.equal(calls.filter((c) => c.startsWith("insights")).length, 1);
  });

  test("a stranger's list is never written: a read never writes", async () => {
    await renderPanel({}, false);
    assert.deepEqual(
      calls.filter((c) => c.startsWith("insights")),
      [],
    );
    assert.equal(
      document.querySelector('[aria-label="Writing insights"]'),
      null,
    );
  });

  test("under 3 entries, or already written, sends nothing", async () => {
    await renderPanel({
      items: entries.slice(0, 2),
      status: "NOT_ENOUGH_ENTRIES" as never,
    });
    await renderPanel({ status: "READY" as never });
    assert.deepEqual(
      calls.filter((c) => c.startsWith("insights")),
      [],
    );
  });

  test("a quota refusal names the limit, with the reset", async () => {
    insightsAnswer = {
      success: false,
      failure: {
        code: "BUDGET_EXCEEDED",
        reason: "USER_CAP",
        retryAt: "2099-01-01T15:40:00.000Z",
      },
    };
    await renderPanel();
    const text = document.body.textContent ?? "";
    assert.match(text, /You've used your AI insights for now/);
    assert.match(text, /try again/i);
    assert.equal(
      document.querySelector('[aria-label="Writing insights"]'),
      null,
    );
    insightsAnswer = { success: true, status: "PENDING" };
  });
});

describe("H5-73 / F-94: the page hands Insights its rows, its add and the band doors", () => {
  const facetsOf = (kind: string) => ({
    kind,
    city: null,
    state: null,
    style: null,
    country: null,
    maker: null,
  });
  const withKinds = {
    ...data,
    items: items.map((row, i) => ({
      ...row,
      facets: facetsOf(i === 0 ? "Nebbiolo" : "Tempranillo"),
    })),
  };
  const ready = {
    items: items.map((row) => ({
      id: row.id,
      band: row.band,
      name: row.name,
      countryCode: null,
      region: null,
      primaryCategory: null,
    })),
    aiInsights: null,
    contentUpdatedAt: null,
    status: "READY" as const,
    failureReason: null,
    retryAt: null,
    showPlaceStats: false,
  };
  const renderInsights = async (
    pageData: typeof data,
    insightsData: typeof ready,
  ) => {
    await act(async () =>
      root.render(
        <Provider value={client}>
          <TooltipProvider>
            <TierListViewPage data={pageData} insightsData={insightsData} />
          </TooltipProvider>
        </Provider>,
      ),
    );
    await act(async () => new Promise((r) => setTimeout(r, 0)));
  };

  test("Top of each kind reads the page's rows: their kinds and links", async () => {
    tabValue = "insights";
    await renderInsights(withKinds, ready);
    const links = [...document.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    assert.ok(links.includes("/wines/w-0"), "no link to the page's row");
    assert.match(document.body.textContent ?? "", /Top of each kind/);
  });

  test("a Shape bar opens Rankings showing only that band", async () => {
    tabValue = "insights";
    await renderInsights(data, ready);
    await click(button(/^Outstanding: 1 wines\. Show them/));
    assert.deepEqual(tabSets, ["rankings"]);
    tabValue = "rankings";
    await renderInsights(data, ready);
    const body = document.body.textContent ?? "";
    assert.match(body, /Barolo/);
    assert.doesNotMatch(body, /Rioja|Chianti/);
  });

  test("the owner's too-few Insights offers the page's add; a friend's does not", async () => {
    tabValue = "insights";
    const few = { ...ready, items: ready.items.slice(0, 1) };
    await renderInsights(data, {
      ...few,
      status: "NOT_ENOUGH_ENTRIES" as never,
    });
    assert.ok(button("Add a wine"));
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderInsights(
      { ...data, isOwner: false, history: null as never },
      { ...few, status: "NOT_ENOUGH_ENTRIES" as never },
    );
    assert.throws(() => button("Add a wine"));
  });
});

describe("F-89c: the scrubber is the board's short rail", () => {
  test("280 px, held low in a 48 px lane down the board", async () => {
    await render();
    const rail = document.querySelector<HTMLElement>('[data-slot="scrubber"]');
    assert.ok(rail, "no scrubber");
    assert.equal(rail?.dataset.rail, "short");
    assert.equal(rail?.style.height, "280px");
    const holder = rail?.parentElement;
    // The DOM here drops a `max()` top, so the rule is read from its source.
    assert.match(holder?.className ?? "", /\bsticky\b/);
    const { SHORT_RAIL_TOP } = await import("@/components/app/parts/Scrubber");
    assert.equal(SHORT_RAIL_TOP, "max(4rem, calc(100dvh - 446px))");
    const lane = holder?.parentElement;
    assert.equal(lane?.dataset.slot, "scrubber-lane");
    assert.match(lane?.className ?? "", /\bw-12\b/);
    assert.match(lane?.className ?? "", /\bself-stretch\b/);
  });
});

describe("Quick look (F-151 / F-152 / F-155)", () => {
  /** What the stand-in server was asked, by operation. */
  const asked: { operation: string; variables: Record<string, unknown> }[] = [];
  const answering = new Client({
    url: "http://test.invalid/graphql",
    exchanges: [fetchExchange],
    fetch: (async (url: unknown, init?: { body?: unknown }) => {
      // urql sends a query as a GET (its variables in the URL), a mutation
      // as a POST.
      const params = new URL(String(url)).searchParams;
      const body = (
        init?.body === undefined || init.body === null
          ? {
              operationName: params.get("operationName") ?? undefined,
              variables: JSON.parse(params.get("variables") ?? "{}"),
            }
          : JSON.parse(String(init.body))
      ) as {
        operationName?: string;
        variables?: Record<string, unknown>;
      };
      const operation = body.operationName ?? "";
      asked.push({ operation, variables: body.variables ?? {} });
      const data =
        operation === "QuickLookItemFavorite"
          ? {
              item: {
                __typename: "QueryItemSuccess",
                data: {
                  __typename: "Wine",
                  id: body.variables?.id,
                  isFavorite: false,
                },
              },
            }
          : operation === "SetItemFavorite"
            ? {
                setFavorite: {
                  __typename: "SetFavoritePayload",
                  favorited: body.variables?.favorited,
                  itemId: body.variables?.itemId,
                  itemType: body.variables?.type,
                },
              }
            : null;
      return new Response(JSON.stringify({ data }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });

  const renderLook = async (pageData: typeof data = data) => {
    asked.length = 0;
    await act(async () =>
      root.render(
        <Provider value={answering}>
          <TooltipProvider>
            <TierListViewPage data={pageData} insightsData={insights} />
          </TooltipProvider>
        </Provider>,
      ),
    );
  };

  /** A hold on a row (its long-press, as the context menu). */
  const holdRow = async (name: string) => {
    const link = [...document.querySelectorAll("a")].find((a) =>
      a.getAttribute("aria-label")?.startsWith(`${name}, #`),
    );
    assert.ok(link, `no row ${name}`);
    await act(async () => {
      link?.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
      await new Promise((r) => setTimeout(r, 0));
    });
  };

  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

  const look = () =>
    document.querySelector<HTMLElement>('[data-slot="quick-look"]');

  test("a floating card over the scrim: counter and Close above, prev/next by the list's kind", async () => {
    await renderLook();
    await holdRow("Rioja");
    const card = look();
    assert.ok(card, "the hold opened no quick look");
    assert.equal(card?.getAttribute("role"), "dialog");
    assert.ok(
      document.querySelector('[data-slot="quick-look-scrim"]'),
      "no scrim",
    );
    assert.match(
      card?.querySelector('[data-slot="quick-look-counter"]')?.textContent ??
        "",
      /^2 of 3/,
    );
    assert.ok(button("Close the quick look"));
    // W3-8: a wine list says wine, never place.
    assert.ok(button("Previous wine"));
    assert.ok(button("Next wine"));
    assert.throws(() => button("Previous place"));
    // No photo: the kind's glyph and Add a photo, to the entry's page.
    const add = [...(card?.querySelectorAll("a") ?? [])].find(
      (a) => a.textContent?.trim() === "Add a photo",
    );
    assert.equal(add?.getAttribute("href"), "/wines/w-1?photo=1");
  });

  test("Favorite reads the viewer's heart, then writes that entry's", async () => {
    await renderLook();
    await holdRow("Rioja");
    await settle();
    assert.deepEqual(
      asked.find((a) => a.operation === "QuickLookItemFavorite")?.variables,
      { id: "w-1", type: "WINE" },
    );
    const heart = button("Favorite");
    assert.equal(heart.getAttribute("aria-pressed"), "false");
    assert.equal(heart.disabled, false, "the heart waits for its read");
    await click(heart);
    await settle();
    assert.deepEqual(
      asked.find((a) => a.operation === "SetItemFavorite")?.variables,
      { itemId: "w-1", type: "WINE", favorited: true },
    );
    assert.equal(button("Favorite").getAttribute("aria-pressed"), "true");
  });

  test("the owner's band chip opens the bands and moves that row, naming it", async () => {
    await renderLook();
    await holdRow("Rioja");
    await click(button("#2 in Good. Change band"));
    const bands = document.querySelector(
      '[role="radiogroup"][aria-label="Band"]',
    );
    assert.ok(bands, "the band chip opened no band sheet");
    const veryGood = [
      ...(bands?.querySelectorAll('[role="radio"]') ?? []),
    ].find((el) => el.textContent?.includes("Very good")) as
      HTMLElement | undefined;
    assert.ok(veryGood);
    await click(veryGood as HTMLElement);
    assert.deepEqual(calls, ["reorder tl-1 4 row-1", "refresh"]);
    assert.deepEqual(movedIds, ["row-1"]);
    assert.ok(look(), "the quick look stays open after the move");
  });

  test("a stranger's quick look has no band chip, and nothing writes the list", async () => {
    await renderLook({ ...data, isOwner: false, history: null });
    await holdRow("Rioja");
    assert.ok(look());
    assert.throws(() => button(/Change band$/));
    const chip = look()?.querySelector('[data-slot="quick-look-band"]');
    assert.equal(chip?.tagName, "SPAN", "the band is shown, not a control");
    assert.deepEqual(calls, []);
  });
});

// =============================================================================
// F-214 / F-215 (V3-5, V3-6): where the page sits on a 390 screen
// =============================================================================

type Rect = { top: number; bottom: number; height: number };
const rect = (top: number, bottom: number): Rect => ({
  top,
  bottom,
  height: bottom - top,
});

describe("F-214 / F-215: geometry on a phone", () => {
  /** The rect each element reports; zero where this returns null. */
  let rectOf: (el: Element) => Rect | null = () => null;
  const realRect = Element.prototype.getBoundingClientRect;
  const realObserver = globalThis.IntersectionObserver;

  /**
   * An IntersectionObserver answering from the rects above: a target shows
   * when its bottom is below the root's top edge (the scroller's, or the
   * viewport's 0) as a negative top `rootMargin` pulls that edge down.
   */
  class GeometryObserver {
    static live = new Set<GeometryObserver>();
    targets: Element[] = [];
    constructor(
      private callback: IntersectionObserverCallback,
      private options: IntersectionObserverInit = {},
    ) {
      GeometryObserver.live.add(this);
    }
    observe(target: Element) {
      this.targets.push(target);
      this.fire();
    }
    unobserve() {}
    disconnect() {
      this.targets = [];
      GeometryObserver.live.delete(this);
    }
    takeRecords() {
      return [];
    }
    fire() {
      const root = this.options.root;
      const rootTop =
        root instanceof Element ? root.getBoundingClientRect().top : 0;
      const inset = -Number.parseFloat(this.options.rootMargin ?? "0");
      const entries = this.targets.map((target) => {
        const box = target.getBoundingClientRect();
        return {
          target,
          boundingClientRect: box,
          isIntersecting: box.height > 0 && box.bottom > rootTop + inset,
        };
      });
      this.callback(
        entries as unknown as IntersectionObserverEntry[],
        this as unknown as IntersectionObserver,
      );
    }
  }

  let scrolls: number[] = [];
  beforeEach(() => {
    scrolls = [];
    container.setAttribute("data-app-scroller", "");
    container.scrollBy = ((options: ScrollToOptions) => {
      scrolls.push(options.top ?? 0);
    }) as typeof container.scrollBy;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const box = rectOf(this) ?? rect(0, 0);
      return {
        ...box,
        left: 0,
        right: 390,
        width: 390,
        x: 0,
        y: box.top,
      } as DOMRect;
    };
    globalThis.IntersectionObserver =
      GeometryObserver as unknown as typeof IntersectionObserver;
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = realRect;
    globalThis.IntersectionObserver = realObserver;
    GeometryObserver.live.clear();
    rectOf = () => null;
  });

  const compactBar = () =>
    document.querySelector('[data-slot="list-compact-bar"]');

  test("F-215: at rest the large title shows alone; the bar folds in once it slides under", async () => {
    let title = rect(16, 54);
    rectOf = (el) =>
      el === container ? rect(0, 700) : el.tagName === "H1" ? title : null;
    await render();
    assert.equal(compactBar(), null, "no compact bar over the title at rest");
    title = rect(6, 44);
    await act(async () => {
      for (const observer of GeometryObserver.live) observer.fire();
    });
    assert.ok(compactBar(), "the bar folds in once the title is under it");
  });

  test("F-215: a title not laid out yet (mid transition) is not folded", async () => {
    rectOf = (el) => (el === container ? rect(0, 700) : null);
    await render();
    assert.equal(compactBar(), null);
  });

  test("F-214: after each move the picked row is scrolled clear of the band head and the dock", async () => {
    // The clear view: under the band head (56 + 44) and over the dock (640)
    // less the move's toast above it.
    const clearBottom = 640 - MOVE_TOAST_PX;
    let rioja = rect(300, 364);
    rectOf = (el) => {
      if (el === container) return rect(0, 700);
      if (el.getAttribute("data-slot") === "band-bar") return rect(56, 100);
      if (el.getAttribute("data-slot") === "edit-bar") return rect(640, 700);
      if (el.firstElementChild?.id === "row-1") return rioja;
      return null;
    };
    await render();
    await editOrder();
    await click(row("Rioja"));
    assert.deepEqual(scrolls, [], "a row already in sight stays put");
    // A move that leaves it half under the sticky band head…
    rioja = rect(70, 134);
    await click(button("Move down one"));
    assert.deepEqual(scrolls, [70 - 100 - KEEP_IN_VIEW_GAP]);
    // …and one that leaves it behind the toast and dock: each lands it in
    // sight.
    rioja = rect(540, 604);
    await click(button("Move up one"));
    assert.deepEqual(scrolls.slice(1), [604 - clearBottom + KEEP_IN_VIEW_GAP]);
  });

  test("V3-20: with no dock, as on a desktop, the row still clears the toast", () => {
    let row = rect(560, 624);
    rectOf = (el) => {
      if (el === container) return rect(0, 700);
      if (el.firstElementChild?.id === "row-1") return row;
      return null;
    };
    container.innerHTML = '<div><div id="row-1"></div></div>';
    keepRowInView("row-1");
    // The toast is 24 up and about 68 tall: its top is at 608.
    assert.deepEqual(scrolls, [624 - 608 + KEEP_IN_VIEW_GAP]);
    row = rect(400, 464);
    keepRowInView("row-1");
    assert.equal(scrolls.length, 1);
  });
});
