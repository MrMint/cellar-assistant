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

/** DESK-7: from `md` but under `lg`, where a column has no room. */
let narrow = false;
// From md: every media query matches (the page is the desktop's).
/** R-251: a phone, which can be turned (`turn`). */
let phone = false;
const turned = new Set<() => void>();
const matches = (query: string) =>
  !phone && !(narrow && query.includes("1200"));
window.matchMedia = ((query: string) => ({
  matches: matches(query),
  media: query,
  onchange: null,
  addEventListener: (
    _: string,
    heard: (event: { matches: boolean }) => void,
  ) => {
    turned.add(() => heard({ matches: matches(query) }));
  },
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

type Toast = { message: string; options?: { undo?: () => void } };
const toasts: Toast[] = [];
const calls: string[] = [];
/** `?add=` as the page reads it (H5-92). */
let addParam: string | null = null;
/** Which reorder calls (1-based, this test) fail. */
let failingReorders: number[] = [];
/** The `seq` each reorder answers with, 8 then 9 unless a test says. */
let reorderSeqs: number[] = [];
let reorders = 0;
/** What each Undo answers, by the seq it names. */
let undoReplies = new Map<number, unknown>();

mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => calls.push("refresh"),
    replace: (href: string) => calls.push(`replace ${href}`),
    push: (href: string) => calls.push(`push ${href}`),
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("nuqs", () => ({
  parseAsStringLiteral: () => ({ withDefault: (value: string) => value }),
  useQueryState: (key: string) => [
    key === "tab" ? "rankings" : key === "add" ? addParam : null,
    (value: string | null) => {
      if (key === "add") addParam = value;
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
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: ({
    actions,
    meta,
    search,
  }: {
    actions?: unknown;
    meta?: string;
    search?: { placeholder?: string; onQuery?: (query: string) => void };
  }) => (
    <div
      data-slot="test-header"
      data-meta={meta}
      data-placeholder={search?.placeholder}
    >
      {search?.onQuery !== undefined && (
        // The header field, claimed by the page (F-137): each keystroke
        // goes to `onQuery`.
        <input
          data-slot="test-header-search"
          aria-label={search.placeholder}
          onChange={(event) => search.onQuery?.(event.target.value)}
        />
      )}
      {actions as never}
    </div>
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
type Candidate = { id: string; name: string };
mock.module("@/components/tier-list/desktop/AddPlacesDialog", () => ({
  AddPlacesDialog: ({
    open,
    sections,
    onConfirm,
  }: {
    open: boolean;
    sections: readonly { title: string; candidates: readonly Candidate[] }[];
    onConfirm: (chosen: readonly Candidate[]) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Add a place">
        {sections.map((section) => (
          <section key={section.title} aria-label={section.title}>
            {section.candidates.map((c) => c.name).join(", ")}
          </section>
        ))}
        <button
          type="button"
          onClick={() => onConfirm([{ id: "p-9", name: "Bar Nine" }])}
        >
          Add these
        </button>
      </div>
    ) : null,
}));
mock.module("@/components/tier-list/desktop/PairwiseDialog", () => ({
  PairwiseDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="Place it" /> : null,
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
      reorders += 1;
      return failingReorders.includes(reorders)
        ? { success: false, error: "Couldn’t move it." }
        : { success: true, editSeq: reorderSeqs[reorders - 1] ?? 7 + reorders };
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
      const reply = undoReplies.get(expectedSeq);
      if (reply !== undefined) return reply;
      return {
        success: true,
        applied: edit,
        history: { canUndo: false, canRedo: true, undo: null, redo: edit },
      };
    },
    redoAction: async () => ({ success: false, error: "no" }),
  }),
}));

/** F-221: the location permission the page sees (no fix in these tests). */
let geoPermission = "unknown";
let geoLocation: { latitude: number; longitude: number } | null = null;
mock.module("@/components/map/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    location: geoLocation,
    loading: false,
    error: null,
    permission: geoPermission,
    request: () => calls.push("geo request"),
    dismiss: () => {},
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListViewPage, moreLabel, updatedWords, withPanePlace } =
  await import("./TierListViewPage");

/** F-91: the place list's TASTED suggestion, a place visited, not ranked. */
const tasted = {
  tierList: {
    __typename: "TierList",
    id: "tl-p",
    addSuggestions: {
      edges: [
        {
          cursor: "c1",
          node: {
            section: "TASTED",
            entryType: "PLACE",
            myScore: null,
            cellarName: null,
            bottleCount: null,
            logCount: 2,
            lastTastedAt: null,
            friendBand: null,
            friendCount: null,
            friend: null,
            place: {
              id: "p-7",
              name: "Bar Seven",
              displayName: null,
              primaryCategory: "bar",
              locality: null,
              countryCode: null,
              photos: { edges: [] },
            },
            item: null,
          },
        },
      ],
    },
  },
};
/** F-221: "Pick a place instead" finds a place with a point. */
const wherePick = {
  placeSearch: {
    __typename: "PlaceSearchConnection",
    edges: [
      {
        cursor: "w1",
        node: {
          id: "ps-1",
          name: "Hotel Lobby",
          place: {
            id: "p-40",
            name: "Hotel Lobby",
            displayName: null,
            locality: "Brooklyn",
            countryCode: "US",
            location: { lat: 40.001, lng: -74 },
          },
        },
      },
    ],
  },
};
/**
 * The API, as far as these tests ask it: Add places' suggestions answer;
 * anything else never does (loading, as on a slow line).
 */
const asked: string[] = [];
const answer = async (url: unknown, init?: { body?: unknown }) => {
  asked.push(`${decodeURIComponent(String(url))} ${String(init?.body ?? "")}`);
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    operationName?: string;
    query?: string;
  };
  const isSuggestions =
    body.operationName === "TierListAddSuggestions" ||
    (body.query ?? "").includes("query TierListAddSuggestions");
  // A short query goes as a GET, its document in the URL.
  if (String(url).includes("TierListWherePick"))
    return new Response(JSON.stringify({ data: wherePick }), {
      headers: { "content-type": "application/json" },
    });
  if (!isSuggestions) return new Promise<Response>(() => {});
  return new Response(JSON.stringify({ data: tasted }), {
    headers: { "content-type": "application/json" },
  });
};
const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [fetchExchange],
  fetch: answer as typeof fetch,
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
const insights: {
  items: never[];
  aiInsights: null;
  contentUpdatedAt: string | null;
  showPlaceStats: boolean;
} = {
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
  addParam = null;
  narrow = false;
  phone = false;
  geoLocation = null;
  asked.length = 0;
  window.localStorage.clear();
  failingReorders = [];
  reorderSeqs = [];
  reorders = 0;
  undoReplies = new Map();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const render = async (
  pageData: typeof data = data,
  cappedTotal?: number,
  extra: { updatedAt?: string | null; insights?: typeof insights } = {},
) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <TierListViewPage
            data={pageData}
            insightsData={extra.insights ?? insights}
            cappedTotal={cappedTotal ?? null}
            updatedAt={extra.updatedAt ?? null}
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

  test("Swap them trades two picked rows, moving one at a time, on this list", async () => {
    await render();
    await click(rowLink("Barolo"), { metaKey: true });
    await click(rowLink("Chianti"), { metaKey: true });
    assert.ok(document.querySelector('section[aria-label^="Compare 2"]'));
    await click(button("Swap them"));
    assert.deepEqual(
      calls.filter((call) => call.startsWith("reorder")),
      ["reorder tl-1 4 row-1,row-2,row-0", "reorder tl-1 4 row-2,row-1,row-0"],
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
    // F-90: off to Lists in place of the dead URL, and said; no refresh of
    // the deleted list's own route. It leaves once the confirm's own history
    // entry is off (afterHistorySettles), or that Back would undo it.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    assert.ok(calls.includes("replace /tier-lists"));
    assert.equal(calls.includes("refresh"), false);
    assert.ok(toasts.some((t) => t.message === "Deleted Reds"));
  });

  test("a reader gets no Edit order and no Add", async () => {
    await render({ ...data, isOwner: false, history: null as never });
    assert.equal(hasButton("Edit order"), false);
    assert.equal(hasButton(/^Add a /), false);
  });

  test("F-58: the ⋯ label names only what the sheet holds", () => {
    // A beer or wine list's sheet has no Show on the map.
    assert.equal(
      moreLabel({ map: false, share: true, details: true }),
      "More for this list: share, details",
    );
    assert.equal(
      moreLabel({ map: true, share: true, details: true }),
      "More for this list: map, share, details",
    );
    // A friend's list: no Details.
    assert.equal(
      moreLabel({ map: false, share: true, details: false }),
      "More for this list: share",
    );
  });
});

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const placeItems = ["Bar Zero", "Bar One"].map((name, i) => ({
  ...items[i],
  id: `prow-${i}`,
  name,
  href: `/places/p-${i}`,
  location: { latitude: 40 + i, longitude: -74 },
}));
const places = {
  ...data,
  id: "tl-p",
  name: "Bars",
  listType: "place",
  items: placeItems as typeof items,
  itemCount: placeItems.length,
};
const emptyPlaces = { ...places, items: [], itemCount: 0 };
const addPlacesOpen = () =>
  document.querySelector('[role="dialog"][aria-label="Add a place"]') !== null;
const cmdZ = () => key(document.body, { key: "z", metaKey: true });

describe("qa2 lists: the desktop page", () => {
  /** The row holding focus, by name (never compared as a node: slow). */
  const focusedRow = () =>
    items.find(
      (item) =>
        document.activeElement?.closest(`#${item.id}`) !== null &&
        document.activeElement?.closest(`#${item.id}`) !== undefined,
    )?.name;
  const insightsColumn = () => hasButton("Hide");
  const bandNav = (band: number) => {
    const found = document.querySelector<HTMLElement>(
      `nav[aria-label="Jump to a band"] button[data-band="${band}"]`,
    );
    assert.ok(found, `no band ${band} in the index`);
    return found;
  };
  const twoBands = {
    ...data,
    items: items.map((item, i) => ({ ...item, band: i === 0 ? 4 : 3 })),
  };

  test("DESK-10: ] selects and focuses the next band's first row", async () => {
    await render(twoBands);
    await pressKey("j");
    await pressKey("]");
    assert.equal(focusedRow(), "Rioja");
    await pressKey("[");
    assert.equal(focusedRow(), "Barolo");
  });

  test("DESK-11: a band in the index selects its first row", async () => {
    await render(twoBands);
    await click(bandNav(3));
    assert.equal(focusedRow(), "Rioja");
    await pressKey("j");
    assert.equal(focusedRow(), "Chianti");
  });

  test("DESK-12: Add places asks for no more nearby places than the API gives", async () => {
    geoLocation = { latitude: 40, longitude: -74 };
    await render(places);
    await click(button("Add a place"));
    await wait(30);
    const nearby = asked.filter((ask) => /"limit":\s*\d+/.test(ask));
    assert.ok(nearby.length > 0, "nearby places were never asked for");
    for (const ask of nearby)
      assert.ok(Number(/"limit":\s*(\d+)/.exec(ask)?.[1]) <= 20, ask);
  });

  test("DESK-18: a hidden Insights has a way back, and stays hidden next time", async () => {
    await render();
    assert.ok(insightsColumn());
    await click(button("Hide"));
    assert.equal(insightsColumn(), false);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    assert.equal(insightsColumn(), false, "the choice was forgotten");
    assert.equal(button("Insights").getAttribute("aria-pressed"), "false");
    await click(button("Insights"));
    assert.ok(insightsColumn());
  });

  test("DESK-7: under lg Insights waits behind its button, and lies over the list", async () => {
    narrow = true;
    await render();
    assert.equal(insightsColumn(), false);
    await click(button("Insights"));
    assert.ok(
      document.querySelector('[data-slot="list-side-over"]')?.textContent,
    );
    await click(button("Hide"));
    assert.equal(document.querySelector('[data-slot="list-side-over"]'), null);
  });

  test("LISTS-4, LISTS-7: someone else's list says whose it is, with a link, and what it is", async () => {
    await render({
      ...data,
      isOwner: false,
      history: null as never,
      description: "Bottles worth a detour" as never,
      owner: { id: "u-2", name: "Riley", avatarUrl: null },
    } as never);
    const link = document.querySelector('a[href="/users/u-2"]');
    assert.match(link?.textContent ?? "", /By Riley/);
    assert.match(document.body.textContent ?? "", /Bottles worth a detour/);
  });
});

describe("Lists-desktop add (F-88, F-91, F-92)", () => {
  test("F-88: on an empty place list, both empty-state buttons open Add places", async () => {
    await render(emptyPlaces);
    await click(button("Add a place"));
    assert.ok(addPlacesOpen(), "Add a place opens Add places");
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(emptyPlaces);
    await wait(30);
    await click(button("Add from where you’ve been"));
    assert.ok(addPlacesOpen(), "Add from where you’ve been opens it too");
    // LISTS-10: and holds only that.
    assert.deepEqual(
      [...document.querySelectorAll('[role="dialog"] section')].map((el) =>
        el.getAttribute("aria-label"),
      ),
      ["Visited, not ranked"],
    );
  });

  test("F-88: ?add=1 opens Add places on a place list", async () => {
    addParam = "1";
    await render(places);
    assert.ok(addPlacesOpen());
  });

  test("F-91: Add places offers what you visited and haven't ranked, with no location", async () => {
    await render(emptyPlaces);
    await click(button("Add a place"));
    await wait(30);
    const visited = document.querySelector(
      'section[aria-label="Visited, not ranked"]',
    );
    assert.equal(visited?.textContent, "Bar Seven");
  });

  test("F-92: Edit order's ⌘Z stays off behind Add places and the pairwise step", async () => {
    await render(places);
    await editOrder();
    // An edit made here, which ⌘Z would take back.
    await key(button("Reorder Bar One"), { key: "5" });
    assert.equal(button(/^Undo/).disabled, false, "there is an edit to undo");
    await click(button("Add a place"));
    assert.ok(addPlacesOpen());
    await cmdZ();
    await click(button("Add these"));
    assert.ok(document.querySelector('[role="dialog"][aria-label="Place it"]'));
    await cmdZ();
    assert.deepEqual(
      calls.filter((c) => c.startsWith("undo")),
      [],
    );
  });
});

describe("R-251: Add keeps its surface and its text as the phone is turned", () => {
  const turn = async (onSide: boolean) => {
    phone = !onSide;
    await act(async () => {
      for (const tell of turned) tell();
    });
    await wait(40);
  };
  const search = () =>
    document.querySelector<HTMLInputElement>('[role="dialog"] input');

  for (const [what, list] of [
    ["a drinks list", undefined],
    ["a place list", places],
  ] as const) {
    test(what, async () => {
      phone = true;
      addParam = "1";
      await render(list);
      await wait(40);
      const field = search();
      assert.ok(field);
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(field),
          "value",
        )?.set?.call(field, "Muga");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      for (const onSide of [true, false]) {
        await turn(onSide);
        assert.equal(search()?.value, "Muga");
        assert.equal(addPlacesOpen(), false);
      }
    });
  }

  test("opened on desktop, Add places stays, and what it hands on is still placed", async () => {
    addParam = "1";
    await render(places);
    await wait(40);
    await turn(false);
    assert.ok(addPlacesOpen());
    await click(button("Add these"));
    assert.ok(document.querySelector('[role="dialog"][aria-label="Place it"]'));
  });

  test("not the owner: no Add at either width", async () => {
    addParam = "1";
    await render({ ...places, isOwner: false });
    await wait(40);
    assert.equal(addPlacesOpen(), false);
    await turn(false);
    assert.equal(search(), null);
  });
});

describe("Keys on the desktop list (F-94)", () => {
  test('"/" is left to the header search, not swallowed by the phone search', async () => {
    await render();
    const slash = new KeyboardEvent("keydown", {
      key: "/",
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      document.body.dispatchEvent(slash);
      await settle();
    });
    assert.equal(slash.defaultPrevented, false);
  });
});

describe("Swap them across bands (F-89)", () => {
  const banded = {
    ...data,
    items: items.map((item, i) => ({ ...item, band: i === 0 ? 5 : 4 })),
  };
  const noMore = {
    success: true,
    applied: edit,
    history: { canUndo: false, canRedo: true, undo: null, redo: edit },
  };
  const swapPair = async () => {
    await render(banded);
    await click(rowLink("Barolo"), { metaKey: true });
    await click(rowLink("Chianti"), { metaKey: true });
    await click(button("Swap them"));
  };

  const undoSwap = async () => {
    const swapped = toasts.find((t) => t.message === "Swapped");
    assert.ok(swapped?.options?.undo);
    await act(async () => {
      swapped.options?.undo?.();
      await settle();
    });
    await wait(0);
  };
  const undos = () => calls.filter((c) => c.startsWith("undo"));

  test("a half-done swap is taken back, not left with no Undo", async () => {
    failingReorders = [2];
    undoReplies.set(8, noMore);
    await swapPair();
    assert.equal(calls.filter((c) => c.startsWith("reorder")).length, 2);
    assert.deepEqual(undos(), ["undo tl-1 #8"]);
    assert.match(toasts.at(-1)?.message ?? "", /Nothing moved\.$/);
  });

  test("H-29: its Undo takes back its own two moves, newest first", async () => {
    undoReplies.set(9, noMore);
    undoReplies.set(8, noMore);
    await swapPair();
    await undoSwap();
    assert.deepEqual(undos(), ["undo tl-1 #9", "undo tl-1 #8"]);
    assert.equal(toasts.at(-1)?.message, "Swap undone");
  });

  test("H-29: an entry moved since: neither goes back, and it says so", async () => {
    undoReplies.set(9, { success: false, error: "Changed.", moved: true });
    await swapPair();
    await undoSwap();
    assert.deepEqual(undos(), ["undo tl-1 #9"], "only its own edit is named");
    assert.equal(
      toasts.at(-1)?.message,
      "This list changed somewhere else. The swap stays.",
    );
    assert.equal(toasts.at(-1)?.options?.tone, "error");
  });

  test("H-29: another device's edit between the two: neither is tried", async () => {
    reorderSeqs = [8, 10];
    await swapPair();
    await undoSwap();
    assert.deepEqual(undos(), []);
    assert.equal(
      toasts.at(-1)?.message,
      "This list changed somewhere else. The swap stays.",
    );
  });
});

describe("The place pane and the meta line (F-93, F-96)", () => {
  test("F-93: the pane gets the row's place, so it is named for it", () => {
    const pane = withPanePlace(placeItems[1] as never, "p-1");
    assert.equal(pane.place?.name, "Bar One");
    assert.equal(pane.place?.id, "p-1");
    assert.deepEqual(pane.place?.location.coordinates, [-74, 41]);
    assert.deepEqual(withPanePlace(undefined, "p-1"), {});
  });

  test("F-96: Updated is the later of the entries' and the list's own change", async () => {
    const now = new Date("2026-12-10T12:00:00Z");
    assert.equal(
      updatedWords(["2026-11-30T12:00:00Z", "2026-12-02T12:00:00Z"], now),
      "Updated Dec 2",
    );
    assert.equal(
      updatedWords(["2025-03-04T12:00:00Z", null], now),
      "Updated Mar 4, 2025",
    );
    assert.equal(updatedWords([null, undefined, "nonsense"], now), null);
    const year = new Date().getFullYear();
    await render(data, undefined, {
      insights: { ...insights, contentUpdatedAt: `${year}-11-30T12:00:00Z` },
      updatedAt: `${year}-01-02T12:00:00Z`,
    });
    assert.equal(
      document
        .querySelector('[data-slot="test-header"]')
        ?.getAttribute("data-meta"),
      "Private · 3 wines · Updated Nov 30",
    );
  });

  test("F-41: once mounted, Updated is the viewer's own day, not UTC's", () => {
    const zone = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      // 7 pm in Chicago on Dec 10 is 01:00 UTC on Dec 11.
      const evening = ["2026-12-11T01:00:00Z"];
      const now = new Date("2026-12-11T02:00:00Z");
      // The server render and hydration: UTC parts, the same everywhere.
      assert.equal(updatedWords(evening, now), "Updated Dec 11");
      // After mount: the day the viewer made the edit.
      assert.equal(updatedWords(evening, now, true), "Updated Dec 10");
      // New Year's Eve evening is still last year where the viewer is.
      assert.equal(
        updatedWords(["2027-01-01T01:00:00Z"], now, true),
        "Updated Dec 31",
      );
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

/** Types into the header field the page claimed, as a person would. */
const typeInHeader = async (text: string) => {
  const field = document.querySelector<HTMLInputElement>(
    '[data-slot="test-header-search"]',
  );
  if (field === null) throw new Error("the page claimed no header field");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  });
};
const rowNames = () =>
  [...document.querySelectorAll("a")]
    .map((a) => a.getAttribute("aria-label") ?? "")
    .filter((label) => /, #\d/.test(label))
    .map((label) => label.slice(0, label.indexOf(", #")));

describe("fix-polish-b (F-105, F-142, F-144, F-148, F-157)", () => {
  test("F-144: Enter opens the selected row's page; Space the pane (FR-2)", async () => {
    const { handleAppKey } = await import("@/components/app/overlays/app-keys");
    const press = (name: string) =>
      act(async () => {
        handleAppKey(
          {
            key: name,
            metaKey: false,
            ctrlKey: false,
            altKey: false,
            target: document.body,
            preventDefault: () => {},
          },
          { navigate: () => {}, openKeys: () => {}, focusSearch: () => false },
          { armed: false },
        );
        await settle();
      });
    await render(places);
    await press("j");
    await press("Enter");
    assert.ok(
      calls.includes("push /places/p-0"),
      `Enter went to the page: ${calls.join(", ")}`,
    );
  });

  test("F-148: the header field is the list's own search and filters its rows", async () => {
    await render();
    const header = document.querySelector('[data-slot="test-header"]');
    assert.equal(header?.getAttribute("data-placeholder"), "Search this list");
    assert.deepEqual(rowNames(), ["Barolo", "Rioja", "Chianti"]);
    await typeInHeader("rio");
    assert.deepEqual(rowNames(), ["Rioja"]);
    await typeInHeader("");
    assert.deepEqual(rowNames(), ["Barolo", "Rioja", "Chianti"]);
  });

  test("F-157: Edit order's key strip names J K", async () => {
    await render();
    await editOrder();
    const strip = document.querySelector('[data-slot="edit-keys"]');
    assert.match(strip?.textContent ?? "", /JK\s*Pick next, previous/);
  });

  test("F-105: Add stays the one solid when Compare opens (Compare has none)", async () => {
    await render();
    const solid = () => button("Add a wine").className.includes("bg-primary");
    assert.ok(solid(), "Add is the page's solid");
    await click(rowLink("Barolo"), { metaKey: true });
    await click(rowLink("Chianti"), { metaKey: true });
    assert.ok(document.querySelector('section[aria-label^="Compare 2"]'));
    assert.ok(solid(), "Add keeps its variant while Compare is open");
  });

  test("F-142: the place pane gets when the place joined the list", () => {
    const joined = { ...placeItems[1], addedAt: "2026-11-01T10:00:00.000Z" };
    assert.equal(
      withPanePlace(joined as never, "p-1").addedAt,
      "2026-11-01T10:00:00.000Z",
    );
    assert.equal(
      "addedAt" in withPanePlace(placeItems[1] as never, "p-1"),
      false,
    );
  });
});

const pressKey = (name: string) =>
  act(async () => {
    const { handleAppKey } = await import("@/components/app/overlays/app-keys");
    handleAppKey(
      {
        key: name,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      },
      { navigate: () => {}, openKeys: () => {}, focusSearch: () => false },
      { armed: false },
    );
    await settle();
  });
const toolbar = () =>
  document.querySelector<HTMLElement>(
    '[role="toolbar"][aria-label="List actions"]',
  );
const pickedRows = () => document.querySelectorAll("[data-compare]").length;
const typeInto = async (field: HTMLInputElement, text: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("fix-final-lists-a (F-214, F-215, F-216, F-221, F-224)", () => {
  test("F-214: with two picked, the toolbar reads 2 selected with Clear", async () => {
    await render(places);
    assert.ok(hasButton("Filter"));
    await click(rowLink("Bar Zero"), { metaKey: true });
    await click(rowLink("Bar One"), { metaKey: true });
    assert.match(toolbar()?.textContent ?? "", /2 selected/);
    assert.equal(hasButton("Filter"), false, "no Filter while picking");
    assert.equal(hasButton("Near me"), false, "no Near me while picking");
    assert.ok(hasButton("Add a place"), "Add keeps its job");
    await click(button("Clear"));
    assert.equal(pickedRows(), 0);
    assert.equal(
      document.querySelector('section[aria-label^="Compare 2"]'),
      null,
    );
    assert.ok(hasButton("Filter"), "the tools come back");
  });

  test("F-215: applied filters sit under the toolbar as removable chips, with the count", async () => {
    await render();
    await click(button("Filter"));
    const panel = document.querySelector('[data-slot="list-filter-panel"]');
    const chip = panel?.querySelector<HTMLButtonElement>(
      'button[aria-pressed="false"]',
    );
    assert.ok(chip, "the panel offers a chip");
    await click(chip);
    const row = document.querySelector('[data-slot="applied-filters"]');
    assert.ok(row, "the applied row is drawn");
    assert.match(row.textContent ?? "", /\d+ of 3/);
    const remove = row.querySelector<HTMLButtonElement>(
      'button[aria-label^="Remove the filter"]',
    );
    assert.ok(remove);
    await click(remove);
    assert.equal(document.querySelector('[data-slot="applied-filters"]'), null);
  });

  test("F-216: an empty list has one solid Add a place, and the tasted way in", async () => {
    await render(emptyPlaces);
    await wait(30);
    const solids = [...document.querySelectorAll("button")].filter(
      (el) =>
        (el.textContent ?? "").trim() === "Add a place" &&
        el.getAttribute("data-variant") === "default",
    );
    assert.equal(solids.length, 1, "one solid Add a place");
    assert.equal(
      button("Add from where you’ve been").getAttribute("data-variant"),
      "outline",
    );
  });

  test("F-224: Escape out of Compare clears the picks, and Space opens the pane", async () => {
    await render(places);
    await click(rowLink("Bar Zero"), { metaKey: true });
    await click(rowLink("Bar One"), { metaKey: true });
    // A browser's ⌘-click leaves focus on the row's link.
    rowLink("Bar One").focus();
    assert.ok(document.querySelector('section[aria-label^="Compare 2"]'));
    await pressKey("Escape");
    await wait(20);
    assert.equal(
      document.querySelector('section[aria-label^="Compare 2"]'),
      null,
    );
    assert.equal(pickedRows(), 0, "no row stays picked");
    // The row that keeps focus is the selection, not a stray ring.
    const selected = [...document.querySelectorAll("[data-selected]")];
    assert.equal(selected.length, 1);
    assert.ok(selected[0]?.contains(rowLink("Bar One")));
    // Space on the focused row is the list's, not the link's (a scroll).
    await key(rowLink("Bar One"), { key: " " });
    await wait(500);
    assert.ok(
      document.querySelector('[data-slot="list-place-pane"]'),
      "Space opens the pane",
    );
  });

  test("F-221: location off, Pick a place instead opens the where pick and sorts near it", async () => {
    geoPermission = "denied";
    try {
      await render(places);
      await click(button("Near me"));
      await click(button("Pick a place instead"));
      const field = document.querySelector<HTMLInputElement>(
        'input[aria-label="Search places"]',
      );
      assert.ok(field, "the where pick opens with a search field");
      await typeInto(field, "hotel");
      await wait(400);
      await click(button(/^Hotel Lobby/));
      await wait(20);
      assert.equal(
        button("Near me").getAttribute("aria-pressed"),
        "true",
        "Nearest is on, from the picked place",
      );
    } finally {
      geoPermission = "unknown";
    }
  });

  test("F-236: after Pick a place instead, the footer names the picked place", async () => {
    geoPermission = "denied";
    try {
      await render(places);
      await click(button("Near me"));
      await click(button("Pick a place instead"));
      const field = document.querySelector<HTMLInputElement>(
        'input[aria-label="Search places"]',
      );
      assert.ok(field);
      await typeInto(field, "hotel");
      await wait(400);
      await click(button(/^Hotel Lobby/));
      await wait(20);
      const text = document.body.textContent ?? "";
      assert.match(text, /distances from Hotel Lobby/);
      assert.doesNotMatch(text, /distances from you/);
    } finally {
      geoPermission = "unknown";
    }
  });

  test("F-221: location off, the quiet button explains how to turn it on", async () => {
    geoPermission = "denied";
    try {
      await render(places);
      await click(button("Near me"));
      await click(button(/How to turn it on|Open Settings/));
      const help = document.querySelector('[data-slot="location-help"]');
      assert.ok(help, "the steps are shown, not just a close");
      assert.match(help.textContent ?? "", /Location/);
    } finally {
      geoPermission = "unknown";
    }
  });
});

const railBands = () =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      'nav[aria-label="Jump to a band"] button[data-band]',
    ),
  ].map((b) => `${b.dataset.band}:${b.textContent?.replace(/^\D+/, "") ?? ""}`);

describe("fix-final2-lists (F-266, F-269)", () => {
  test("F-266: under a filter the rail keeps every band with n of m", async () => {
    await render();
    const before = railBands().length;
    await typeInHeader("rio");
    assert.deepEqual(rowNames(), ["Rioja"]);
    const after = railBands();
    assert.equal(after.length, before, "no band dropped");
    assert.ok(after.includes("4:1 of 3"), `Very good reads 1 of 3: ${after}`);
    assert.ok(after.includes("5:0 of 0"), `an empty band stays: ${after}`);
  });

  test("F-266: with nothing matching, the rail stays beside the empty state", async () => {
    await render();
    await typeInHeader("zzz");
    assert.deepEqual(rowNames(), []);
    assert.ok(
      document.querySelector('nav[aria-label="Jump to a band"]'),
      "the rail stays",
    );
    assert.ok(railBands().includes("4:0 of 3"), `${railBands()}`);
  });

  test("F-266: with the panel open and nothing matching, the rail stays too", async () => {
    await render();
    await click(button("Filter"));
    await typeInHeader("zzz");
    assert.ok(document.querySelector('[data-slot="list-filter-none"]'));
    assert.ok(
      document.querySelector('nav[aria-label="Jump to a band"]'),
      "the rail stays",
    );
    assert.ok(toolbar(), "the toolbar stays over the empty state");
  });

  const focusLost = () =>
    document.activeElement === null || document.activeElement === document.body;

  test("F-269: removing an applied chip keeps focus off <body>", async () => {
    await render();
    await click(button("Filter"));
    const chip = document.querySelector<HTMLButtonElement>(
      '[data-slot="list-filter-panel"] button[aria-pressed="false"]',
    );
    assert.ok(chip);
    await click(chip);
    const remove = document.querySelector<HTMLButtonElement>(
      '[data-slot="applied-filters"] button[aria-label^="Remove the filter"]',
    );
    assert.ok(remove);
    remove.focus();
    await click(remove);
    await wait(20);
    assert.equal(document.querySelector('[data-slot="applied-filters"]'), null);
    assert.equal(focusLost(), false, "focus moved to a neighbour");
    assert.match(document.activeElement?.textContent ?? "", /^Filter/);
  });

  test("F-269: the empty state's Clear search keeps focus off <body>", async () => {
    await render();
    await typeInHeader("zzz");
    const clear = button("Clear search");
    clear.focus();
    await click(clear);
    await wait(20);
    assert.deepEqual(rowNames(), ["Barolo", "Rioja", "Chianti"]);
    assert.equal(focusLost(), false, "focus moved to a neighbour");
  });

  test("F-269: Esc on Turn on location returns focus to Near me", async () => {
    geoPermission = "denied";
    try {
      await render(places);
      const near = button("Near me");
      near.focus();
      await click(near);
      const how = button(/How to turn it on/);
      how.focus();
      await click(how);
      assert.ok(document.querySelector('[data-slot="location-help"]'));
      await key(document.activeElement ?? document.body, { key: "Escape" });
      await wait(150);
      assert.equal(document.querySelector('[data-slot="location-help"]'), null);
      assert.ok(document.activeElement === near, "back on Near me");
    } finally {
      geoPermission = "unknown";
    }
  });

  test("F-266: the filter panel draws Near me before a location is known", async () => {
    await render(places);
    await click(button("Filter"));
    const near = document.querySelector(
      '[data-slot="list-filter-panel"] [role="group"][aria-label="Near me"]',
    );
    assert.ok(near, "the Near me group is drawn");
    const chips = near.querySelectorAll<HTMLButtonElement>("button");
    assert.ok(chips.length >= 2);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    const first = chips[0];
    assert.ok(first);
    await click(first);
    assert.ok(
      document.querySelector('[role="dialog"]'),
      "a Near me chip with no location asks for it",
    );
  });
});

describe("fix-final5 (F-284, F-285)", () => {
  test("F-284: each Compare pick wears the board's check, and says so to a screen reader", async () => {
    await render(places);
    await click(rowLink("Bar Zero"), { metaKey: true });
    await click(rowLink("Bar One"), { metaKey: true });
    const rows = [...document.querySelectorAll("[data-compare]")];
    assert.equal(rows.length, 2);
    for (const row of rows) {
      const check = row.querySelector('[data-slot="compare-check"]');
      assert.ok(check, "the picked row draws a check mark");
      assert.equal(check.getAttribute("aria-hidden"), "true");
      const link = row.querySelector("a");
      assert.match(link?.getAttribute("aria-label") ?? "", /picked to compare/);
    }
    assert.equal(
      document.querySelectorAll('[data-slot="compare-check"]').length,
      2,
      "only the picked rows",
    );
  });

  test("F-285: with a filter applied, a band's head reads matching of all", async () => {
    await render();
    await click(button("Filter"));
    const panel = document.querySelector('[data-slot="list-filter-panel"]');
    const chip = [
      ...(panel?.querySelectorAll<HTMLButtonElement>(
        'button[aria-pressed="false"]',
      ) ?? []),
    ].find((el) => (el.textContent ?? "").startsWith("Very good"));
    assert.ok(chip, "the Band group offers Very good");
    await click(chip);
    const heads = [
      ...document.querySelectorAll('[data-slot="band-bar"] > span:last-child'),
    ].map((el) => el.textContent ?? "");
    assert.ok(heads.length > 0, "band heads are drawn");
    for (const head of heads) assert.match(head, /^\d+ of \d+$/);
  });
});

describe("the phone's list header (F-49)", () => {
  test("the title beside Back is AppBar's t-screen, never a large title", async () => {
    const desk = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...desk(query),
      matches: false,
    })) as typeof window.matchMedia;
    try {
      await render();
      const h1s = document.querySelectorAll("h1");
      assert.equal(h1s.length, 1);
      const h1 = h1s[0];
      assert.equal(h1?.textContent, data.name);
      assert.ok(h1?.closest('[data-slot="app-bar"]'), "in the bar's row");
      assert.ok(h1?.classList.contains("t-screen"));
      assert.ok(!h1?.classList.contains("t-large"));
    } finally {
      window.matchMedia = desk;
    }
  });
});
