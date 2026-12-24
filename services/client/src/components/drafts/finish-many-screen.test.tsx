/**
 * Finish many (P6), over a scripted server: each state of the board, and what
 * each press sends. The drinks are made up.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/to-finish" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
// biome-ignore lint/suspicious/noDocumentCookie: happy-dom; lib/clock reads document.cookie.
document.cookie = "ca-fixture-now=2026-12-07T15:00:00Z";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/to-finish",
  useSearchParams: () => new URLSearchParams(),
}));
let refreshed = 0;
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    refreshed += 1;
  },
}));

type Toast = { message: string; undo?: () => void; actionLabel?: string };
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
    return toasts.length;
  },
}));

let width = 390;
window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && width >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;
delete (Element.prototype as { animate?: unknown }).animate;

const HOME = { __typename: "Cellar", id: "c-home", name: "Home Cellar" };
const LAKE = { __typename: "Cellar", id: "c-lake", name: "Lake House" };

type Batch = Record<string, unknown> & { id: string; status: string };
const batchOf = (over: Partial<Batch> = {}): Batch => ({
  __typename: "BottleBatch",
  id: "batch-1",
  action: "CONFIRM_DRAFTS",
  status: "RUNNING",
  createdAt: new Date(Date.now() - 60_000).toISOString(),
  finishedAt: null,
  undoableUntil: new Date(Date.now() + 86_400_000).toISOString(),
  bottlesTotal: 8,
  bottlesDone: 2,
  bottlesFailed: 0,
  bottlesSkipped: 0,
  bottlesUndone: 0,
  bottlesStayed: 0,
  drinksTotal: 3,
  drinksDone: 1,
  draftsMade: 0,
  draftsStayed: 0,
  draftsToFinish: 0,
  stayedDraftCellars: { edges: [] },
  locationsCleared: 0,
  checkInId: null,
  cellars: { edges: [{ node: { bottles: 8, cellar: HOME } }] },
  ...over,
});

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
type Answer =
  | Record<string, unknown>
  | "lost"
  | Promise<unknown>
  | ((variables: Record<string, unknown>) => Record<string, unknown>);
/** Each operation's answers, in turn; the last one stands. */
let answers: Record<string, Answer[]> = {};

const node = (draft: (typeof READY)[number]) => ({
  cursor: draft.id,
  node: {
    ...draft,
    __typename: "ItemOnboarding",
    status: "NEEDS_DETAILS",
    toFinishReason: "UNFINISHED",
    frontLabelImageId: null,
    readFailure: null,
    photoTakenAt: null,
    place: null,
  },
});
const page = (drafts: typeof READY) => ({
  toFinishCount: drafts.length,
  toFinish: {
    __typename: "ToFinishConnection",
    totalCount: drafts.length,
    pageInfo: { hasNextPage: false, endCursor: null },
    edges: drafts.map(node),
  },
});
const conflict = (reason: string) => ({
  answer: {
    __typename: "ConflictError",
    code: "CONFLICT",
    message: "no",
    reason,
    retryAt: null,
  },
});

/** The cache needs every object's type; the answers here leave the lists' out. */
const LISTS: Record<string, string> = {
  cellars: "BatchCellar",
  stayedDraftCellars: "BatchCellar",
  needs: "DraftNeedCount",
  entries: "BatchEntry",
  toFinish: "ToFinish",
};
const typed = (value: unknown, key = ""): unknown => {
  if (Array.isArray(value)) return value.map((each) => typed(each, key));
  if (typeof value !== "object" || value === null) return value;
  const list = LISTS[key];
  const inner = "edges" in value ? "Connection" : "node" in value ? "Edge" : "";
  return {
    ...(list === undefined ? {} : { __typename: `${list}${inner}` }),
    ...(key === "pageInfo" ? { __typename: "PageInfo" } : {}),
    ...Object.fromEntries(
      Object.entries(value).map(([name, each]) => [
        name,
        typed(
          each,
          name === "edges" || (name === "node" && key !== "toFinish")
            ? key
            : name in LISTS || name === "pageInfo"
              ? name
              : "",
        ),
      ]),
    ),
  };
};

globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    variables?: Record<string, unknown>;
  };
  const operationName =
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ?? "";
  const variables = body.variables ?? {};
  sent.push({ operationName, variables });
  const queue = answers[operationName] ?? [];
  // A promise is an answer still on its way.
  const next = queue.length > 1 ? queue.shift() : queue[0];
  const given = await (typeof next === "function" ? next(variables) : next);
  if (given === "lost") throw new TypeError("Failed to fetch");
  const needs = variables.needs as string[] | undefined;
  const data =
    given ??
    (operationName === "ToFinishDrafts"
      ? page(
          variables.ready === true
            ? READY
            : ASKING.filter(({ need }) => needs?.includes(need ?? "")),
        )
      : {});
  return new Response(JSON.stringify({ data: typed(data) }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const base = {
  itemType: "WINE" as const,
  displayMaker: null,
  vintageAnswer: "UNANSWERED" as const,
  confirmedFields: ["name"],
  imageId: null,
  imageUrl: null,
  noCellar: false,
  updatedAt: "2026-12-07T09:00:00Z",
  reason: "UNFINISHED" as const,
};
const drink = (
  id: string,
  name: string,
  cellarId: string | null,
  quantity: number,
  need: DraftNeed | null,
) => ({
  ...base,
  id,
  cellarId,
  quantity,
  need,
  kindUnknown: need === "NO_KIND",
  displayName: name,
  draftFields: { name },
});
const READY = [
  drink("r1", "Alder Red", "c-home", 5, null),
  drink("r2", "Birch White", "c-home", 1, null),
  drink("r3", "Cedar Rose", "c-lake", 2, null),
];
const ASKING = [
  drink("a1", "Dune Red", "c-home", 1, "NO_YEAR"),
  drink("a2", "Elm White", "c-home", 1, "NO_YEAR"),
  drink("a3", "Fern", "c-home", 1, "NO_KIND"),
];
const SUMMARY: ToFinishSummary = {
  total: 6,
  readyDrinks: 3,
  readyBottles: 8,
  newDrinks: 3,
  cellars: [
    { bottles: 6, cellar: HOME },
    { bottles: 2, cellar: LAKE },
  ],
  needs: [
    { need: "NO_KIND", count: 1 },
    { need: "NO_YEAR", count: 2 },
  ],
};
const summaryAnswer = (over: Partial<ToFinishSummary>) => {
  const { cellars, needs, ...rest } = { ...SUMMARY, ...over };
  return {
    toFinishSummary: {
      __typename: "ToFinishSummary",
      ...rest,
      cellars: { edges: cellars.map((each) => ({ node: each })) },
      needs: { edges: needs.map((each) => ({ node: each })) },
    },
  };
};

import type { BottleBatch } from "@/lib/api/batch";
import type { ToFinishSummary } from "@/lib/api/to-finish";
import type { FinishManyLoad } from "./load";
import type { DraftNeed, MenuMatch } from "./needs";

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { Provider } = await import("urql");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { BottleBatchQuery, toBatch } = await import("@/lib/api/batch");
const { StayedDialog } = await import("./StayedDialog");
const { NeedsDetailsScreen } = await import("./NeedsDetailsScreen");

/** The app's own client: a write's answer reaches what is on screen. */
let client = makeApiClient({ fetch: globalThis.fetch }).client;

const asBatch = (batch: Batch): BottleBatch =>
  toBatch(batch as unknown as Parameters<typeof toBatch>[0]);

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const show = async ({
  drafts = ASKING,
  many = {},
  endCursor = null,
  menuMatches = [],
}: {
  menuMatches?: readonly MenuMatch[];
  drafts?: typeof ASKING;
  endCursor?: string | null;
  many?: Partial<FinishManyLoad>;
} = {}) => {
  const load: FinishManyLoad = {
    summary: SUMMARY,
    ready: READY,
    batch: null,
    ...many,
  };
  await act(async () =>
    root.render(
      <Provider value={client}>
        <NeedsDetailsScreen
          cellar={null}
          cellars={[
            { id: "c-home", name: "Home Cellar" },
            { id: "c-lake", name: "Lake House" },
          ]}
          count={load.summary.total}
          drafts={drafts}
          endCursor={endCursor}
          menuMatches={menuMatches}
          failed={false}
          many={load}
        />
      </Provider>,
    ),
  );
  await flush(5);
};
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    el.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
    );
  });
  await flush(20);
};
const named = (name: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>("button, [role=checkbox]"),
  ].find(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);
const rows = () =>
  [...document.querySelectorAll('[data-slot="draft-row"] .t-body')].map(
    (each) => each.textContent,
  );
const chips = () =>
  [...document.querySelectorAll('[data-slot="filter-chip"]')].map(
    (each) => each.textContent,
  );
const chip = (word: string) =>
  [...document.querySelectorAll('[data-slot="filter-chip"]')].find((each) =>
    each.textContent?.startsWith(word),
  );
const inputs = (operationName: string) =>
  sent
    .filter((each) => each.operationName === operationName)
    .map(({ variables }) => variables.input as Record<string, unknown>);
const text = () => document.body.textContent ?? "";

beforeEach(() => {
  client = makeApiClient({ fetch: globalThis.fetch }).client;
  width = 390;
  sent.length = 0;
  toasts.length = 0;
  answers = {};
  refreshed = 0;
  resetLayers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
});

describe("to-finish", () => {
  test("the panel holds what is ready, the list the rest, and the count both", async () => {
    await show();
    const panel = slot("ready-panel")?.textContent ?? "";
    assert.match(panel, /3 new drinks/);
    assert.match(panel, /Added to the catalog everyone shares/);
    assert.match(panel, /Home Cellar6 bottles/);
    assert.match(text(), /6 drinks/);
    assert.deepEqual(rows(), ["Dune Red", "Elm White", "Fern"]);
    assert.deepEqual(chips(), ["No year2", "No kind1"]);
    assert.ok(named("Add new") === undefined);
  });

  test("R-524: with a menu's matches the count is Home's", async () => {
    await show({
      menuMatches: [
        {
          menuScanId: "m1",
          placeName: "Old Mill",
          count: 3,
          latestAt: "2026-12-07T09:00:00Z",
        },
      ],
    });
    assert.match(text(), /7 to finish/);
    assert.doesNotMatch(text(), /6 drinks/);
  });

  test("Add sends the button's own numbers, once, and shows it going", async () => {
    answers = {
      ConfirmDrafts: [{ answer: batchOf() }],
      BottleBatch: [{ bottleBatch: batchOf() }],
    };
    await show();
    await click(named("Add 8 bottles"));
    const [input, ...more] = inputs("ConfirmDrafts");
    assert.equal(more.length, 0);
    assert.equal(input?.expectedDrinks, 3);
    assert.equal(input?.expectedBottles, 8);
    assert.equal(input?.except, undefined);
    assert.ok(slot("ready-panel") === null);
    const panel = slot("batch-panel");
    assert.match(panel?.textContent ?? "", /Adding 2 of 8/);
    assert.match(panel?.textContent ?? "", /You can leave/);
    // One of its drinks is in since the page was read.
    assert.match(text(), /5 drinks/);
    assert.ok(named("Stop"));
  });

  test("R-463: one line says how many were in the catalog and what wasn’t saved", async () => {
    const done = batchOf({
      status: "COMPLETED",
      finishedAt: new Date().toISOString(),
      bottlesDone: 8,
      drinksDone: 3,
    });
    const entry = (draftId: string) => ({
      id: `e-${draftId}`,
      status: "DONE",
      code: null,
      cellarItemId: null,
      draftId,
      rowIndex: null,
      bottles: 1,
    });
    const now = (id: string, status: string, over = {}) => ({
      itemOnboarding: {
        __typename: "ItemOnboarding",
        ...READY[0],
        id,
        status,
        reopenCount: 0,
        frontLabelImageId: null,
        toFinishReason: null,
        readFailure: null,
        photoTakenAt: null,
        place: null,
        barcode: null,
        barcodeType: null,
        confidence: null,
        matchCount: null,
        ...over,
      },
    });
    const both = (over = {}) =>
      ["r1", "r2", "r3"].map((id) =>
        now(
          id,
          id === "r3" ? "CONFIRMED" : "MATCHED",
          id === "r1"
            ? { draftFields: { name: "Alder Red", country: "Chile" }, ...over }
            : over,
        ),
      );
    const byDraft = ({
      onboardingId,
    }: Record<string, unknown>): Record<string, unknown> =>
      both().find(({ itemOnboarding }) => itemOnboarding.id === onboardingId) ??
      {};
    answers = {
      ConfirmDrafts: [{ answer: batchOf() }],
      BottleBatch: [{ bottleBatch: done }],
      BatchEntries: [
        {
          bottleBatch: {
            __typename: "BottleBatch",
            id: "batch-1",
            entries: {
              totalCount: 3,
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: ["r1", "r2", "r3"].map((id) => ({ node: entry(id) })),
            },
          },
        },
      ],
      DraftNow: [byDraft],
      NeedsDetailsDraftNow: [byDraft],
      MovedBottle: [
        {
          myCellars: {
            __typename: "CellarConnection",
            edges: [
              {
                __typename: "CellarEdge",
                node: {
                  ...HOME,
                  item: {
                    __typename: "CellarItem",
                    id: "b-1",
                    item: { __typename: "Wine", id: "w-1", type: "WINE" },
                  },
                },
              },
            ],
          },
        },
      ],
      ItemSummary: [
        {
          item: {
            __typename: "QueryItemSuccess",
            data: {
              __typename: "Wine",
              id: "w-1",
              type: "WINE",
              name: "Alder Red",
              country: "France",
              description: null,
              barcode: null,
            },
          },
        },
      ],
    };
    await show();
    await click(named("Add 8 bottles"));
    await flush(2_300);
    assert.deepEqual(
      toasts.map(({ message }) => message),
      [
        "1 drink was already in the catalog. Your details for it weren’t saved.",
      ],
    );
  });

  test("no answer: the same tap is sent again with the same id", async () => {
    answers = {
      ConfirmDrafts: ["lost", { answer: batchOf() }],
      LastBatch: [{ me: { __typename: "Viewer", id: "u", lastBatch: null } }],
      BottleBatch: [{ bottleBatch: batchOf() }],
    };
    await show();
    await click(named("Add 8 bottles"));
    assert.match(text(), /Couldn’t add them. Try again./);
    await click(named("Add 8 bottles"));
    const [first, second] = inputs("ConfirmDrafts");
    assert.ok(first?.batchId);
    assert.equal(second?.batchId, first?.batchId);
    assert.ok(slot("batch-panel"));
  });

  test("ready changed: nothing goes in, the new number shows, a new id asks", async () => {
    answers = {
      ConfirmDrafts: [conflict("READY_CHANGED"), { answer: batchOf() }],
      ToFinishSummary: [
        summaryAnswer({ readyDrinks: 4, readyBottles: 9, newDrinks: 4 }),
      ],
      BottleBatch: [{ bottleBatch: batchOf() }],
    };
    await show();
    await click(named("Add 8 bottles"));
    assert.match(text(), /Nothing was added/);
    assert.match(text(), /4 new drinks/);
    assert.ok(slot("batch-panel") === null);
    await click(named("Add 9 bottles"));
    const [first, second] = inputs("ConfirmDrafts");
    assert.equal(second?.expectedBottles, 9);
    assert.notEqual(second?.batchId, first?.batchId);
  });

  test("none ready: chips and list, no panel", async () => {
    await show({
      many: {
        summary: { ...SUMMARY, total: 3, readyDrinks: 0, readyBottles: 0 },
        ready: [],
      },
    });
    assert.ok(slot("ready-panel") === null);
    assert.equal(rows().length, 3);
  });

  test("offline: it can be looked at, and nothing written", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    try {
      await show();
      assert.equal(named("Add 8 bottles")?.disabled, true);
      await click(chip("No year"));
      assert.equal(named("Year for all")?.disabled, true);
    } finally {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: true,
      });
    }
  });
});

describe("a batch the page opens on", () => {
  const open = async (
    over: Partial<Batch>,
    many: Partial<FinishManyLoad> = {},
  ) => {
    const batch = batchOf(over);
    answers = { ...answers, BottleBatch: [{ bottleBatch: batch }] };
    await show({ many: { batch: asBatch(batch), ...many } });
    await flush(20);
  };
  const rest = { ...SUMMARY, total: 5, readyDrinks: 2, readyBottles: 6 };

  test("back: running, started elsewhere", async () => {
    await open({});
    assert.match(slot("batch-panel")?.textContent ?? "", /Started/);
    assert.ok(slot("ready-panel") === null);
  });

  test("stopped: the rest is the panel's own, not a second one's", async () => {
    // One was left out of the batch, so more is ready than its rest.
    await open(
      { status: "STOPPED" },
      { summary: { ...rest, readyDrinks: 3, readyBottles: 7 } },
    );
    assert.match(slot("batch-panel")?.textContent ?? "", /2 of 8 added/);
    assert.ok(named("Add the other 6"));
    assert.ok(slot("ready-panel") === null);
  });

  describe("R-450: a stopped Add, and more ready than its rest", () => {
    const pending = (...ids: string[]) => {
      const { bottleBatch } = failedEntries(...ids);
      return {
        bottleBatch: {
          ...bottleBatch,
          entries: {
            ...bottleBatch.entries,
            edges: bottleBatch.entries.edges.map(({ node }) => ({
              node: { ...node, status: "PENDING", code: null },
            })),
          },
        },
      };
    };

    test("the others can be added, and only they", async () => {
      answers = { BatchEntries: [pending("r1", "r2")] };
      await open({ status: "STOPPED" }, { summary: SUMMARY });
      assert.ok(named("Add the other 6"));
      assert.match(slot("ready-panel")?.textContent ?? "", /1 of 3 drinks/);
      answers.ConfirmDrafts = [{ answer: batchOf({ id: "batch-2" }) }];
      await click(named("Add 2 bottles"));
      const [input] = inputs("ConfirmDrafts");
      assert.deepEqual(
        [input?.expectedDrinks, input?.expectedBottles, input?.except],
        [1, 2, ["r1", "r2"]],
      );
    });

    test("what of its rest went another way isn't on its button", async () => {
      answers = { BatchEntries: [pending("r1", "x9")] };
      await open({ status: "STOPPED" }, { summary: SUMMARY });
      assert.match(slot("batch-panel")?.textContent ?? "", /2 of 7 added/);
      assert.ok(named("Add the other 5"));
      assert.ok(named("Add 3 bottles"));
    });

    test("with none of it left the batch is over", async () => {
      answers = { BatchEntries: [pending("x8", "x9")] };
      await open({ status: "STOPPED" }, { summary: SUMMARY });
      assert.match(slot("batch-line")?.textContent ?? "", /2 bottles added/);
      assert.ok(named("Add 8 bottles"));
    });
  });

  test("R-451: one it refused that is ready all the same is Try again's, not Add's", async () => {
    answers = {
      BatchEntries: [failedEntries("r1")],
      NeedsDetailsDraftNow: [nowIs(READY[0] as (typeof READY)[number])],
    };
    await open(
      { status: "COMPLETED", bottlesDone: 3, bottlesFailed: 5, drinksDone: 2 },
      { summary: SUMMARY },
    );
    assert.ok(named("Add 3 bottles"));
    assert.ok(named("Add 8 bottles") === undefined);
  });

  // R-346: its rows are no drafts of this page's.
  for (const [how, over] of [
    ["stopped", { status: "STOPPED", bottlesDone: 10, drinksDone: 10 }],
    [
      "part failed",
      {
        status: "COMPLETED",
        bottlesDone: 36,
        bottlesFailed: 4,
        drinksDone: 36,
      },
    ],
  ] as const) {
    test(`an import that ${how} leaves what is ready to add`, async () => {
      await open({
        action: "IMPORT",
        bottlesTotal: 40,
        drinksTotal: 40,
        ...over,
      });
      assert.ok(slot("batch-panel"), "the import still says so");
      assert.ok(slot("ready-panel"), "and what is ready can go in");
      assert.ok(named("Add 8 bottles"));
      assert.match(text(), /6 drinks/);
    });
  }

  test("R-350: an import running takes nothing off the count here", async () => {
    const importing = (drinksDone: number) =>
      batchOf({
        action: "IMPORT",
        bottlesTotal: 40,
        drinksTotal: 40,
        bottlesDone: drinksDone,
        drinksDone,
      });
    answers = { BottleBatch: [{ bottleBatch: importing(4) }] };
    await show({ many: { batch: asBatch(importing(1)) } });
    await flush(1200);
    assert.match(slot("batch-panel")?.textContent ?? "", /4 of 40/);
    assert.match(text(), /6 drinks/);
  });

  test("part failed: Try again tries those", async () => {
    await open(
      { status: "COMPLETED", bottlesDone: 6, bottlesFailed: 2, drinksDone: 2 },
      { summary: { ...SUMMARY, readyDrinks: 1, readyBottles: 2 } },
    );
    assert.match(slot("batch-panel")?.textContent ?? "", /2 didn’t go in/);
    answers.ResumeBatch = [{ answer: batchOf() }];
    await click(named("Try again") ?? named("Try the other 2 again"));
    assert.equal(
      sent.find((each) => each.operationName === "ResumeBatch")?.variables
        .retryFailed,
      true,
    );
  });

  const failedEntries = (...ids: string[]) => ({
    bottleBatch: {
      __typename: "BottleBatch",
      id: "batch-1",
      entries: {
        totalCount: ids.length,
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: ids.map((draftId) => ({
          node: {
            __typename: "BatchEntry",
            id: `e-${draftId}`,
            status: "FAILED",
            code: "NOT_READY",
            cellarItemId: null,
            draftId,
            rowIndex: null,
            bottles: 1,
          },
        })),
      },
    },
  });
  const nowIs = (draft: (typeof READY)[number], status = "NEEDS_DETAILS") => ({
    itemOnboarding: { ...node(draft).node, status },
  });

  test("R-404: one it refused is named with what it needs, and later ones can go in", async () => {
    const dune = ASKING[0] as (typeof ASKING)[number];
    const batch = batchOf({
      status: "COMPLETED",
      bottlesDone: 7,
      bottlesFailed: 1,
      drinksDone: 2,
    });
    answers = {
      BottleBatch: [{ bottleBatch: batch }],
      BatchEntries: [failedEntries("a1")],
      NeedsDetailsDraftNow: [nowIs(dune)],
    };
    await show({
      many: {
        batch: asBatch(batch),
        summary: { ...SUMMARY, readyDrinks: 1, readyBottles: 2 },
      },
    });
    await flush(20);
    const list = slot("refused-drafts");
    assert.match(list?.textContent ?? "", /Dune Red.*No year/);
    // Asked again it would refuse again.
    assert.ok(named("Try again") === undefined);
    assert.ok(named("Add 2 bottles"), "what is ready since goes in");
    await click(list?.querySelector("button"));
    assert.ok(slot("finish-one"), "a press opens it");
  });

  test("R-404: what was finished since is no failure", async () => {
    const batch = batchOf({
      status: "COMPLETED",
      bottlesDone: 7,
      bottlesFailed: 1,
      drinksDone: 2,
    });
    answers = {
      BottleBatch: [{ bottleBatch: batch }],
      BatchEntries: [failedEntries("a1")],
      NeedsDetailsDraftNow: [
        nowIs(ASKING[0] as (typeof ASKING)[number], "CONFIRMED"),
      ],
    };
    await show({ many: { batch: asBatch(batch) } });
    await flush(20);
    assert.match(slot("batch-line")?.textContent ?? "", /7 bottles added/);
    assert.doesNotMatch(text(), /didn’t go in/);
  });

  test("R-404, R-431: some went another way: not failed, and not said to be in", async () => {
    const batch = batchOf({ bottlesDone: 0 });
    answers = { BottleBatch: [{ bottleBatch: batch }] };
    await show({ many: { batch: asBatch(batch) } });
    answers.BottleBatch = [
      {
        bottleBatch: {
          ...batch,
          status: "COMPLETED",
          bottlesDone: 3,
          bottlesSkipped: 5,
          drinksTotal: 1,
          drinksDone: 1,
        },
      },
    ];
    await flush(2300);
    const panel = slot("batch-panel")?.textContent ?? "";
    assert.match(panel, /3 bottles added/);
    assert.doesNotMatch(panel, /already in/, "a deleted one is nowhere");
    assert.ok(named("Try again") === undefined);
  });

  test("R-405: over here, but running when the page was read: nothing is offered yet", async () => {
    const running = batchOf();
    const over = batchOf({
      status: "COMPLETED",
      bottlesDone: 8,
      drinksDone: 3,
    });
    // Held from before the page was left.
    await client
      .query(BottleBatchQuery, { id: "batch-1" }, {})
      .toPromise()
      .catch(() => {});
    answers = { BottleBatch: [{ bottleBatch: over }] };
    await client
      .query(
        BottleBatchQuery,
        { id: "batch-1" },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    refreshed = 0;
    await show({ many: { batch: asBatch(running) } });
    assert.ok(slot("ready-panel") === null, "those counts are from before");
    assert.ok(refreshed > 0, "they are asked for again");
  });

  test("R-405: a stopped one whose rest went in some other way offers none of it", async () => {
    await open(
      { status: "STOPPED" },
      { summary: { ...SUMMARY, readyDrinks: 0, readyBottles: 0 } },
    );
    assert.match(slot("batch-line")?.textContent ?? "", /2 bottles added/);
    assert.ok(named("Add the other 6") === undefined);
  });

  describe("R-406: one stopped before the last one", () => {
    const left = batchOf({
      id: "batch-0",
      action: "IMPORT",
      status: "STOPPED",
      createdAt: new Date(Date.now() - 3_600_000).toISOString(),
      bottlesTotal: 400,
      bottlesDone: 180,
      drinksTotal: 400,
      drinksDone: 180,
    });
    const both = async () => {
      localStorage.clear();
      const last = batchOf({
        status: "COMPLETED",
        bottlesDone: 8,
        drinksDone: 3,
      });
      answers = {
        BottleBatch: [{ bottleBatch: last }],
        StoppedBatch: [
          { me: { __typename: "Viewer", id: "u", stoppedBatch: left } },
        ],
      };
      await show({ many: { batch: asBatch(last), stopped: asBatch(left) } });
    };
    const older = () =>
      document.querySelector('[aria-label="Earlier batch"]')?.textContent ??
      null;

    test("it stays, under the last one's own line, and can go on", async () => {
      await both();
      assert.match(slot("batch-line")?.textContent ?? "", /8 bottles added/);
      assert.match(older() ?? "", /180 of 400 added/);
      answers.ResumeBatch = [{ answer: { ...left, status: "RUNNING" } }];
      await click(named("Add the other 220"));
      assert.equal(
        sent.find((each) => each.operationName === "ResumeBatch")?.variables.id,
        "batch-0",
      );
    });

    describe("R-430: a stopped Add whose rest went in some other way", () => {
      const add = {
        ...left,
        action: "CONFIRM_DRAFTS",
        bottlesTotal: 8,
        bottlesDone: 2,
        drinksTotal: 3,
        drinksDone: 1,
      };
      const last = batchOf({
        action: "IMPORT",
        status: "COMPLETED",
        bottlesDone: 8,
        drinksDone: 3,
      });
      const viewer = (batches: Record<string, unknown>) => [
        { me: { __typename: "Viewer", id: "u", ...batches } },
      ];
      const ready = (drinks: number) => ({
        ...SUMMARY,
        readyDrinks: drinks,
        readyBottles: drinks,
      });
      const shown = async () => {
        localStorage.clear();
        answers = {
          BottleBatch: [{ bottleBatch: last }],
          LastBatch: viewer({ lastBatch: last }),
          StoppedBatch: viewer({ stoppedBatch: add }),
        };
        await show({
          many: {
            summary: ready(2),
            batch: asBatch(last),
            stopped: asBatch(add),
          },
        });
        assert.match(older() ?? "", /2 of 8 added/);
        assert.equal(slot("ready-panel"), null);
      };
      const readAgain = async (stopped: typeof add | null) => {
        await show({
          many: {
            summary: ready(2),
            batch: asBatch(last),
            stopped: stopped === null ? null : asBatch(stopped),
          },
        });
        await flush(20);
      };

      test("it goes, and what is ready now can be added", async () => {
        await shown();
        answers.StoppedBatch = viewer({ stoppedBatch: null });
        await readAgain(null);
        assert.equal(older(), null);
        assert.ok(slot("ready-panel"));
        // One of them is a draft again, by its Undo.
        answers.StoppedBatch = viewer({ stoppedBatch: add });
        await readAgain(add);
        assert.match(older() ?? "", /2 of 8 added/);
      });

      test("one stopped before it comes in sight", async () => {
        await shown();
        const first = {
          ...left,
          id: "batch-00",
          createdAt: new Date(Date.now() - 7_200_000).toISOString(),
        };
        answers.StoppedBatch = viewer({ stoppedBatch: first });
        await readAgain(first);
        assert.match(older() ?? "", /180 of 400 added/);
      });

      test("it stays when the read fails", async () => {
        await shown();
        answers.StoppedBatch = ["lost"];
        await readAgain(null);
        assert.match(older() ?? "", /2 of 8 added/);
      });

      test("it stays when the newer one is undone: it is the last again", async () => {
        await shown();
        answers.StoppedBatch = viewer({ stoppedBatch: null });
        answers.LastBatch = viewer({ lastBatch: add });
        await readAgain(null);
        assert.match(older() ?? "", /2 of 8 added/);
      });
    });

    describe("R-520, R-521: a stopped Add behind another batch", () => {
      const pending = (...ids: string[]) => {
        const { bottleBatch } = failedEntries(...ids);
        return {
          bottleBatch: {
            ...bottleBatch,
            entries: {
              ...bottleBatch.entries,
              edges: bottleBatch.entries.edges.map(({ node }) => ({
                node: { ...node, status: "PENDING", code: null },
              })),
            },
          },
        };
      };
      const add = {
        ...left,
        action: "CONFIRM_DRAFTS",
        bottlesTotal: 8,
        bottlesDone: 2,
        drinksTotal: 3,
        drinksDone: 1,
      };
      const open = async (
        last: Batch,
        entries: Record<string, ReturnType<typeof pending>>,
        earlier: Batch = add,
      ) => {
        localStorage.clear();
        const viewer = (batches: Record<string, unknown>) => [
          { me: { __typename: "Viewer", id: "u", ...batches } },
        ];
        answers = {
          BottleBatch: [{ bottleBatch: last }],
          LastBatch: viewer({ lastBatch: last }),
          StoppedBatch: viewer({ stoppedBatch: earlier }),
          BatchEntries: [
            ({ id }) => entries[String(id)] ?? { bottleBatch: null },
          ],
        };
        await show({
          many: { batch: asBatch(last), stopped: asBatch(earlier) },
        });
        await flush(20);
      };
      const done = batchOf({
        action: "IMPORT",
        status: "COMPLETED",
        bottlesDone: 8,
        drinksDone: 3,
      });

      test("it is going again as the page opens: its rest is not Add's", async () => {
        await open(done, {}, { ...add, status: "RUNNING" });
        assert.match(older() ?? "", /Adding 2 of 8 bottles/);
        assert.equal(slot("ready-panel"), null);
      });

      test("the others are Add's, and only they", async () => {
        await open(done, { "batch-0": pending("r1", "r2") });
        assert.ok(named("Add the other 6"));
        assert.match(slot("ready-panel")?.textContent ?? "", /1 of 3 drinks/);
        assert.ok(named("Add 2 bottles"));
      });

      test("R-546: after an Add of the others, they are still not Add's", async () => {
        await open(done, { "batch-0": pending("r1", "r2") });
        const more = batchOf({
          id: "batch-2",
          status: "COMPLETED",
          bottlesTotal: 2,
          bottlesDone: 2,
          drinksTotal: 1,
        });
        answers.ConfirmDrafts = [{ answer: more }];
        answers.BottleBatch = [{ bottleBatch: more }];
        await click(named("Add 2 bottles"));
        await flush(20);
        // Read again: another one is ready by now.
        await show({ many: { batch: asBatch(more), stopped: asBatch(add) } });
        await flush(20);
        assert.ok(named("Add the other 6"));
        assert.match(slot("ready-panel")?.textContent ?? "", /1 of 3 drinks/);
        assert.ok(named("Add 2 bottles"));
      });

      test("its button counts only what it has left", async () => {
        await open(done, { "batch-0": pending("r1", "x9") });
        assert.match(older() ?? "", /2 of 7 added/);
        assert.ok(named("Add the other 5"));
        assert.ok(named("Add 3 bottles"));
      });

      test("some of its rest is the last one's too: only the last one offers it", async () => {
        const stopped = batchOf({
          status: "STOPPED",
          bottlesTotal: 2,
          bottlesDone: 1,
          drinksTotal: 2,
        });
        await open(stopped, {
          "batch-1": pending("r2"),
          "batch-0": pending("r1", "r2"),
        });
        assert.ok(named("Add the other 1"));
        assert.match(older() ?? "", /2 of 8 added/);
        assert.ok(named("Add the other 6") === undefined);
        assert.ok(named("Add 7 bottles"));
        // The last one put away, it is the earlier one's again.
        await click(
          document.querySelector(
            '[aria-label="Last batch"] [aria-label="Close"]',
          ),
        );
        assert.ok(named("Add the other 1") === undefined);
        assert.ok(named("Add the other 6"));
        assert.ok(named("Add 2 bottles"));
        localStorage.clear();
      });
    });

    test("R-516: the last one, stopped, is put away too, and for good", async () => {
      localStorage.clear();
      const last = { ...left, id: "batch-9" };
      answers = {
        BottleBatch: [{ bottleBatch: last }],
        LastBatch: [{ me: { __typename: "Viewer", id: "u", lastBatch: last } }],
      };
      await show({ many: { batch: asBatch(last) } });
      assert.ok(named("Add the other 220"));
      await click(
        document.querySelector(
          '[aria-label="Last batch"] [aria-label="Close"]',
        ),
      );
      assert.equal(slot("batch-panel"), null);
      assert.ok(named("Add 8 bottles"), "what is ready stays");
      await act(async () => root.unmount());
      root = createRoot(container);
      await show({ many: { batch: asBatch(last) } });
      await flush(20);
      assert.equal(slot("batch-panel"), null);
      localStorage.clear();
    });

    test("✕ puts it away, for the next visit too", async () => {
      await both();
      await click(
        document.querySelector(
          '[aria-label="Earlier batch"] [aria-label="Close"]',
        ),
      );
      assert.equal(older(), null);
      await act(async () => root.unmount());
      root = createRoot(container);
      await show({ many: { stopped: asBatch(left) } });
      assert.equal(older(), null);
      localStorage.clear();
    });
  });

  test("Try again goes as it is pressed: focus goes to the batch", async () => {
    await open({ status: "COMPLETED", bottlesDone: 6, bottlesFailed: 2 });
    answers.ResumeBatch = [{ answer: batchOf() }];
    answers.BottleBatch = [{ bottleBatch: batchOf() }];
    const again = named("Try again") ?? named("Try the other 2 again");
    again?.focus();
    await click(again);
    await flush(20);
    assert.ok(again?.isConnected === false);
    assert.ok(
      document.activeElement !== document.body &&
        document.activeElement?.contains(slot("batch-panel")),
    );
  });

  test("later: one line with its Undo, over what is ready now", async () => {
    await open({ status: "COMPLETED", bottlesDone: 8, drinksDone: 3 });
    assert.match(slot("batch-line")?.textContent ?? "", /8 bottles added/);
    assert.ok(slot("ready-panel"));
    assert.ok(slot("batch-panel") === null);
  });

  test("undone: what stayed can be seen", async () => {
    await open({ status: "COMPLETED", bottlesDone: 8, drinksDone: 3 });
    const undone = batchOf({
      status: "UNDONE",
      bottlesDone: 0,
      bottlesUndone: 6,
      bottlesStayed: 2,
    });
    answers = {
      UndoBatch: [{ answer: undone }],
      BottleBatch: [{ bottleBatch: undone }],
      BatchEntries: [
        {
          bottleBatch: {
            __typename: "BottleBatch",
            id: "batch-1",
            entries: {
              totalCount: 1,
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: [
                {
                  node: {
                    __typename: "BatchEntry",
                    id: "e1",
                    status: "STAYED",
                    code: "OPENED",
                    cellarItemId: "ci",
                    draftId: "r3",
                    rowIndex: null,
                    bottles: 2,
                  },
                },
              ],
            },
          },
        },
      ],
      StayedDraft: [
        {
          itemOnboarding: {
            __typename: "ItemOnboarding",
            id: "r3",
            itemType: "WINE",
            itemId: "w3",
            displayName: "Cedar Rose",
            cellarId: "c-lake",
            imageUrl: null,
          },
        },
      ],
    };
    await click(named("Undo, take the 8 back out"));
    assert.match(text(), /6 bottles taken out/);
    await click(named("See them"));
    const link = [...document.querySelectorAll("a")].find((a) =>
      a.textContent?.includes("Cedar Rose"),
    );
    assert.match(link?.getAttribute("href") ?? "", /w3/);
  });
});

describe("choosing", () => {
  test("every ready drink by cellar; what is cleared is left out", async () => {
    answers = {
      ConfirmDrafts: [{ answer: batchOf() }],
      BottleBatch: [{ bottleBatch: batchOf() }],
    };
    await show();
    await click(named("Choose"));
    assert.equal(
      document.querySelectorAll('[data-slot="ready-row"]').length,
      3,
    );
    await click(named("Alder Red"));
    assert.match(text(), /2 of 3 drinks/);
    assert.equal(
      named("All 2 for Home Cellar")?.getAttribute("aria-checked"),
      "mixed",
    );
    const add = [...document.querySelectorAll("button")].filter(
      (b) => b.textContent === "Add 3 bottles",
    );
    await click(add.at(-1));
    const [input] = inputs("ConfirmDrafts");
    assert.deepEqual(input?.except, ["r1"]);
    assert.equal(input?.expectedDrinks, 2);
    assert.equal(input?.expectedBottles, 3);
  });

  test("Clear all leaves nothing to add, and turns back", async () => {
    await show();
    await click(named("Choose"));
    await click(named("Clear all"));
    const off = [...document.querySelectorAll("button")].filter(
      (b) => b.textContent === "Add 0 bottles",
    );
    assert.equal(off.at(-1)?.disabled, true);
    await click(named("Choose all"));
    assert.ok(named("Add 8 bottles"));
  });

  test("a row opens its draft, which stays the panel's", async () => {
    await show();
    await click(named("Choose"));
    await click(document.querySelector('[data-slot="ready-row"]'));
    await flush(50);
    assert.ok(named("Finish later"), "the draft sheet is open");
    assert.ok(!rows().includes("Alder Red"));
  });
});

describe("one answer for many", () => {
  test("a chip shows only its drinks, and the panel steps aside", async () => {
    await show();
    await click(chip("No year"));
    assert.deepEqual(rows(), ["Dune Red", "Elm White"]);
    assert.ok(slot("ready-panel") === null);
    assert.equal(chip("No year")?.getAttribute("aria-pressed"), "true");
    await click(chip("No year"));
    assert.equal(rows().length, 3);
    assert.ok(slot("ready-panel"));
  });

  test("Year for all: No vintage goes on every one, with one Undo", async () => {
    const set = batchOf({
      id: "set-1",
      action: "SET_DRAFTS",
      status: "COMPLETED",
      drinksDone: 2,
      drinksTotal: 2,
    });
    answers = {
      SetDrafts: [{ answer: set }],
      UndoBatch: [{ answer: { ...set, status: "UNDONE" } }],
    };
    await show();
    await click(chip("No year"));
    await click(named("Year for all"));
    assert.match(text(), /Year for 2 drinks/);
    await click(named("No vintage"));
    await flush(20);
    const [input] = inputs("SetDrafts");
    assert.deepEqual(input?.draftIds, ["a1", "a2"]);
    assert.deepEqual(input?.year, { nonVintage: true });
    const toast = toasts.at(-1);
    assert.equal(toast?.message, "2 set to No vintage");
    await act(async () => toast?.undo?.());
    await flush(20);
    assert.deepEqual(
      sent.find((each) => each.operationName === "UndoBatch")?.variables,
      { id: input?.batchId },
    );
    assert.ok(refreshed > 0);
  });

  test("Kind for all: a kind with no style goes on every one at once", async () => {
    const fern = ASKING.filter(({ need }) => need === "NO_KIND");
    const two = [...fern, drink("a4", "Gorse", "c-home", 1, "NO_KIND")];
    const set = batchOf({
      id: "set-2",
      action: "SET_DRAFTS",
      status: "COMPLETED",
      drinksDone: 2,
      drinksTotal: 2,
    });
    answers = {
      ToFinishDrafts: [page(two)],
      SetDrafts: [{ answer: set }],
    };
    await show({
      drafts: two,
      many: { summary: { ...SUMMARY, needs: [{ need: "NO_KIND", count: 2 }] } },
    });
    await click(chip("No kind"));
    await click(named("Kind for all"));
    await click(named("Beer"));
    await flush(20);
    const [input] = inputs("SetDrafts");
    assert.deepEqual(input?.draftIds, ["a3", "a4"]);
    assert.deepEqual(input?.kind, { itemType: "BEER" });
    assert.equal(toasts.at(-1)?.message, "2 set to Beer");
  });

  test("one row's Year is its own", async () => {
    answers = {
      SetDrafts: [
        {
          answer: batchOf({
            action: "SET_DRAFTS",
            status: "COMPLETED",
            drinksDone: 1,
          }),
        },
      ],
    };
    await show();
    await click(chip("No year"));
    await click(named("Year for Elm White"));
    await click(named("2019"));
    const [input] = inputs("SetDrafts");
    assert.deepEqual(input?.draftIds, ["a2"]);
    assert.deepEqual(input?.year, { vintage: 2019 });
  });

  test("the toast's numbers are the batch's", async () => {
    answers = {
      SetDrafts: [
        {
          answer: batchOf({
            action: "SET_DRAFTS",
            status: "COMPLETED",
            drinksDone: 0,
          }),
        },
      ],
    };
    await show();
    await click(chip("No kind"));
    await click(named("Kind for all"));
    await click(named("Beer"));
    assert.deepEqual(inputs("SetDrafts")[0]?.kind, { itemType: "BEER" });
    assert.equal(toasts.at(-1)?.message, "It wasn’t changed");
    assert.equal(toasts.at(-1)?.undo, undefined);
  });
});

describe("an open draft that leaves the list", () => {
  const now = (over: Record<string, unknown>) => ({
    NeedsDetailsDraftNow: [
      {
        itemOnboarding: {
          ...node(drink("a1", "Dune Red", "c-home", 1, null)).node,
          need: null,
          ...over,
        },
      },
    ],
  });
  const reread = async () => {
    await show();
    await click(document.querySelector('[data-slot="draft-row"]'));
    assert.ok(named("Finish later"));
    await show({ drafts: ASKING.slice(1) });
    await flush(20);
  };

  test("ready now: it stays in its sheet, and goes to the panel once closed", async () => {
    answers = now({});
    await reread();
    assert.ok(named("Finish later"), "still open");
    assert.deepEqual(toasts, []);
    await click(named("Finish later"));
    await flush(20);
    assert.deepEqual(rows(), ["Elm White", "Fern"]);
  });

  test("finished somewhere else: it says so and goes", async () => {
    answers = now({ toFinishReason: null, status: "CONFIRMED" });
    await reread();
    assert.equal(
      toasts.at(-1)?.message,
      "Dune Red was already finished or deleted",
    );
    assert.ok(!rows().includes("Dune Red"));
  });
});

test("R-606: on the phone a row with no kind opens on the kind, not a wine", async () => {
  await show();
  await click(
    [...document.querySelectorAll('[data-slot="draft-row"]')][
      rows().indexOf("Fern")
    ],
  );
  const sheet = slot("kind-sheet");
  assert.ok(sheet);
  assert.ok(slot("finish-one") === null);
  // Nobody took a photo of an imported row.
  assert.doesNotMatch(sheet.textContent ?? "", /label/);
});

describe("the desktop", () => {
  beforeEach(() => {
    width = 1440;
  });

  test("the card is current first, its chooser in the pane", async () => {
    await show();
    assert.equal(slot("ready-card")?.getAttribute("aria-current"), "true");
    assert.ok(slot("ready-pane"));
    assert.ok(slot("desktop-pane") === null);
    await click(document.querySelector('[data-slot="draft-row"]'));
    assert.ok(slot("ready-pane") === null);
    assert.ok(slot("desktop-pane"));
    assert.equal(slot("ready-card")?.getAttribute("aria-current"), null);
    await click(slot("ready-card"));
    assert.ok(slot("ready-pane"));
  });

  test("Enter on the card goes into the chooser, a click stays", async () => {
    await show();
    const card = slot("ready-card") as HTMLButtonElement;
    card.focus();
    await click(card);
    assert.ok(document.activeElement === card);
    // A key's click has no count.
    await act(async () => card.click());
    await flush(40);
    assert.ok(slot("ready-pane")?.contains(document.activeElement));
  });

  test("R-611: a pressed chip stays where it is", async () => {
    await show();
    const before = chips();
    assert.equal(before.length, 2);
    await click(chip("No kind"));
    assert.equal(chip("No kind")?.getAttribute("aria-pressed"), "true");
    assert.deepEqual(chips(), before);
  });

  test("R-606: a row with no kind is asked it first, none chosen", async () => {
    const { name: _, ...nameless } = { name: "" };
    await show({
      drafts: [
        ...ASKING,
        {
          ...drink("a5", "", "c-home", 1, "NO_KIND"),
          displayName: null as never,
          draftFields: nameless as never,
        },
      ],
    });
    const open = async (n: number) =>
      click(document.querySelectorAll('[data-slot="draft-row"]')[n]);
    const at = (id: string) => rows().indexOf(id);
    await open(at("Fern"));
    const pane = slot("desktop-pane");
    const kinds = [...(pane?.querySelectorAll('[role="radio"]') ?? [])];
    assert.equal(kinds.length, 6);
    assert.ok(kinds.every((k) => k.getAttribute("aria-checked") === "false"));
    assert.match(pane?.textContent ?? "", /Pick a kind first/);
    assert.ok(!rows().includes("New wine"));
    await open(at("New item"));
    assert.match(slot("desktop-pane")?.textContent ?? "", /New item/);
  });

  test("a chooser row opens in the pane", async () => {
    await show();
    await click(document.querySelector('[data-slot="ready-row"]'));
    await flush(20);
    assert.equal(
      slot("desktop-pane")?.getAttribute("aria-label")?.includes("Alder Red"),
      true,
    );
  });
});

/** An answer that comes when it is let go. */
const late = () => {
  let send: (answer: unknown) => void = () => {};
  const answer = new Promise<unknown>((resolve) => {
    send = resolve;
  });
  return { answer, send };
};

describe("an old answer that comes after a newer one changes nothing", () => {
  test("the chooser's drinks", async () => {
    const old = late();
    const first = page(READY.slice(0, 1));
    answers = {
      ToFinishDrafts: [
        {
          ...first,
          toFinish: {
            ...first.toFinish,
            pageInfo: { hasNextPage: true, endCursor: "r1" },
          },
        },
        old.answer,
        page(READY),
      ],
    };
    await show();
    await click(named("Choose"));
    // The counts are read again while the first list's next page is coming.
    await show({ many: { summary: { ...SUMMARY } } });
    await flush(20);
    const listed = () =>
      document.querySelectorAll('[data-slot="ready-row"]').length;
    assert.equal(listed(), 3);
    old.send(page([]));
    await flush(20);
    assert.equal(listed(), 3);
  });

  test("a chip's page: another chip pressed since keeps its own place", async () => {
    const old = late();
    const more = (drafts: typeof READY, endCursor: string) => {
      const { toFinish, ...rest } = page(drafts);
      return {
        ...rest,
        toFinish: { ...toFinish, pageInfo: { hasNextPage: true, endCursor } },
      };
    };
    answers = {
      NeedsDetails: [old.answer, more(ASKING.slice(2), "kind-2"), page([])],
    };
    await show({ endCursor: "all-2" });
    await click(chip("No year"));
    await click(chip("No kind"));
    // The same drink again, as it was: the row it has stays.
    old.send(
      more([drink("a3", "Fern, before", "c-home", 1, "NO_YEAR")], "year-2"),
    );
    await flush(20);
    assert.deepEqual(rows(), ["Fern"]);
    await click(named("Show more"));
    const last = sent.filter((each) => each.operationName === "NeedsDetails");
    assert.equal(last.at(-1)?.variables.after, "kind-2");
    assert.deepEqual(last.at(-1)?.variables.needs, ["NO_KIND"]);
  });

  test("See them: the batch opened last", async () => {
    const old = late();
    const entries = (draftId: string) => ({
      bottleBatch: {
        __typename: "BottleBatch",
        id: "b",
        entries: {
          totalCount: 1,
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: [
            {
              node: {
                id: draftId,
                status: "STAYED",
                code: null,
                cellarItemId: null,
                draftId,
                rowIndex: null,
                bottles: 1,
              },
            },
          ],
        },
      },
    });
    const stayed = (id: string, displayName: string) => ({
      itemOnboarding: {
        __typename: "ItemOnboarding",
        id,
        itemType: "WINE",
        itemId: "w",
        displayName,
        cellarId: null,
        imageUrl: null,
      },
    });
    answers = {
      BatchEntries: [old.answer, entries("new")],
      StayedDraft: [stayed("new", "The newer"), stayed("old", "The older")],
    };
    const open = async (batchId: string) => {
      await act(async () =>
        root.render(
          <Provider value={client}>
            <StayedDialog batchId={batchId} onClose={() => {}} />
          </Provider>,
        ),
      );
      await flush(20);
    };
    await open("one");
    await open("two");
    assert.match(text(), /The newer/);
    old.send(entries("old"));
    await flush(20);
    assert.match(text(), /The newer/);
    assert.doesNotMatch(text(), /The older/);
  });
});

const typeInto = async (input: HTMLInputElement | null, value: string) => {
  assert.ok(input, "input to type in exists");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const press = (el: Element | null | undefined, key: string) =>
  act(async () => {
    el?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
/** `saveDraft`'s answer. */
const savedAs = (
  draft: ReturnType<typeof drink>,
  over: Record<string, unknown>,
) => ({ saveDraft: { ...node(draft).node, imageUrl: null, ...over } });

describe("R-347: a name being typed in the pane", () => {
  const NAMELESS = {
    ...drink("n1", "", "c-home", 1, "NO_NAME"),
    displayName: null,
    draftFields: {},
    confirmedFields: [] as string[],
    imageId: "f-1",
  };
  const drafts = [NAMELESS, ...ASKING] as unknown as typeof ASKING;
  const summary: ToFinishSummary = {
    ...SUMMARY,
    total: 7,
    needs: [{ need: "NO_NAME", count: 1 }, ...SUMMARY.needs],
  };
  const box = () =>
    document.querySelector<HTMLInputElement>("#to-finish-name-n1");
  const open = async () => {
    width = 1440;
    const draftFields = { name: "Dune" };
    answers = {
      SaveNeedsDetailsDraft: [
        savedAs(NAMELESS as unknown as ReturnType<typeof drink>, {
          displayName: "Dune",
          draftFields,
          need: "CHECK_NAME",
        }),
      ],
    };
    await show({ drafts, many: { summary } });
    await click(chip("No name"));
    await click(document.querySelector('[data-slot="draft-row"]'));
    await act(async () => box()?.focus());
    await typeInto(box(), "Dune");
  };
  const confirmed = () =>
    inputs("SaveNeedsDetailsDraft").map(({ fields, confirmedFields }) => [
      (fields as { name?: string } | undefined)?.name,
      (confirmedFields as string[]).includes("name"),
    ]);

  test("a pause saves the words, confirms nothing, and leaves the pane as it is", async () => {
    await open();
    const typing = box();
    await flush(700);
    assert.deepEqual(confirmed(), [["Dune", false]]);
    assert.ok(slot("desktop-pane"), "still open");
    assert.ok(box() === typing && document.activeElement === typing);
    assert.equal(rows().length, 1, "and still in the list");
  });

  test("leaving the field confirms it, once", async () => {
    await open();
    await flush(700);
    await act(async () => box()?.blur());
    await flush(20);
    await act(async () => box()?.focus());
    await act(async () => box()?.blur());
    await flush(20);
    assert.deepEqual(confirmed(), [
      ["Dune", false],
      ["Dune", true],
    ]);
  });

  test("Enter confirms it", async () => {
    await open();
    await press(box(), "Enter");
    await flush(20);
    assert.deepEqual(confirmed(), [["Dune", true]]);
  });

  test("the window losing focus isn't leaving the field", async () => {
    await open();
    await flush(700);
    await act(async () => {
      // The browser says blur, and the field is still the active element.
      box()?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await flush(20);
    assert.deepEqual(confirmed(), [["Dune", false]]);
  });

  test("a name only read is not confirmed by passing through its box", async () => {
    await open();
    sent.length = 0;
    await click(chip("No year"));
    await click(document.querySelector('[data-slot="draft-row"]'));
    const input =
      document.querySelector<HTMLInputElement>("#to-finish-name-a1");
    sent.length = 0;
    await act(async () => input?.focus());
    await act(async () => input?.blur());
    await flush(20);
    assert.deepEqual(confirmed(), []);
  });

  test("another chip leaves the draft: its name is confirmed and it goes", async () => {
    await open();
    await flush(700);
    await click(chip("No year"));
    await flush(20);
    assert.deepEqual(confirmed().at(-1), ["Dune", true]);
    assert.deepEqual(rows(), ["Dune Red", "Elm White"]);
  });

  test("leaving the page confirms it", async () => {
    await open();
    await act(async () => root.unmount());
    root = createRoot(container);
    await flush(20);
    assert.deepEqual(confirmed(), [["Dune", true]]);
  });
});

describe("R-370: a name typed on while its save is on its way", () => {
  const NAMELESS = {
    ...drink("n1", "", "c-home", 1, "NO_NAME"),
    displayName: null,
    draftFields: {},
    confirmedFields: [] as string[],
    imageId: "f-1",
  } as unknown as ReturnType<typeof drink>;
  const summary: ToFinishSummary = {
    ...SUMMARY,
    total: 7,
    needs: [{ need: "NO_NAME", count: 1 }, ...SUMMARY.needs],
  };
  const list = (first?: Partial<ReturnType<typeof drink>>) =>
    show({
      drafts: [
        ...(first === undefined ? [] : [{ ...NAMELESS, ...first }]),
        ...ASKING,
      ],
      many: { summary },
    });
  const box = () =>
    document.querySelector<HTMLInputElement>("#to-finish-name-n1");
  const names = () =>
    inputs("SaveNeedsDetailsDraft").map(({ fields, confirmedFields }) => [
      (fields as { name?: string } | undefined)?.name,
      (confirmedFields as string[]).includes("name"),
    ]);
  const DUNE = {
    displayName: "Dune",
    draftFields: { name: "Dune" },
    need: "CHECK_NAME" as const,
    updatedAt: "2026-12-07T09:01:00Z",
  };
  const DUNE_RED = {
    ...DUNE,
    displayName: "Dune Red",
    draftFields: { name: "Dune Red" },
    updatedAt: "2026-12-07T09:02:00Z",
  };
  /** Two saves on their way, each answered when it is told to be. */
  const typeTwice = async () => {
    width = 1440;
    const answer: ((value: unknown) => void)[] = [];
    const held = () =>
      new Promise<unknown>((resolve) => {
        answer.push(resolve);
      });
    answers = {
      SaveNeedsDetailsDraft: [
        held(),
        held(),
        savedAs(NAMELESS, {
          ...DUNE_RED,
          confirmedFields: ["name"],
          need: null,
        }),
      ],
      NeedsDetailsDraftNow: [
        { itemOnboarding: { ...node(NAMELESS).node, ...DUNE } },
      ],
    };
    await list({});
    await click(chip("No name"));
    await click(document.querySelector('[data-slot="draft-row"]'));
    await act(async () => box()?.focus());
    await typeInto(box(), "Dune");
    await flush(700);
    await typeInto(box(), "Dune Red");
    await flush(700);
    return {
      first: async () => {
        answer[0]?.(savedAs(NAMELESS, DUNE));
        await flush(20);
      },
      second: async () => {
        answer[1]?.(savedAs(NAMELESS, DUNE_RED));
        await flush(20);
      },
    };
  };

  // Leaving the page saves the name once more: not in the next test's time.
  afterEach(async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    await flush(40);
  });

  test("the first answer leaves the newer words, and leaving confirms them", async () => {
    const answer = await typeTwice();
    await answer.first();
    assert.equal(box()?.value, "Dune Red");
    await act(async () => box()?.blur());
    await answer.second();
    await flush(20);
    assert.deepEqual(names(), [
      ["Dune", false],
      ["Dune Red", false],
      ["Dune Red", true],
    ]);
  });

  test("so does the list, read between the two", async () => {
    const answer = await typeTwice();
    await answer.first();
    await list({ ...DUNE, updatedAt: "2026-12-07T09:01:30Z" });
    assert.equal(box()?.value, "Dune Red");
    await answer.second();
    assert.equal(box()?.value, "Dune Red");
  });

  test("and the draft asked for, once off the list", async () => {
    const answer = await typeTwice();
    await answer.first();
    await list();
    await flush(20);
    assert.ok(
      sent.some((each) => each.operationName === "NeedsDetailsDraftNow"),
    );
    assert.equal(box()?.value, "Dune Red");
    await answer.second();
    assert.equal(box()?.value, "Dune Red");
  });
});

describe("R-348, R-349: the counts are read again after a save", () => {
  beforeEach(() => {
    width = 1440;
  });
  const countBox = () =>
    slot("desktop-pane")?.querySelector<HTMLInputElement>(
      'input:not([id^="to-finish-name"])',
    ) ?? null;
  test("a ready draft closed before its save landed", async () => {
    const saving = late();
    answers = { SaveNeedsDetailsDraft: [saving.answer as Promise<unknown>] };
    await show();
    await click(document.querySelector('[data-slot="ready-row"]'));
    await flush(20);
    await typeInto(countBox(), "6");
    await click(document.querySelectorAll('[data-slot="draft-row"]')[1]);
    await flush(700);
    assert.equal(inputs("SaveNeedsDetailsDraft").length, 1);
    assert.equal(refreshed, 0, "not before the server has it");
    await act(async () =>
      saving.send(savedAs(READY[0] as (typeof READY)[number], { quantity: 6 })),
    );
    await flush(30);
    assert.equal(refreshed, 1);
    assert.ok(!rows().includes("Alder Red"), "the panel's again");
  });

  test("a ready draft still open", async () => {
    answers = {
      SaveNeedsDetailsDraft: [
        savedAs(READY[0] as (typeof READY)[number], { quantity: 6 }),
      ],
    };
    await show();
    await click(document.querySelector('[data-slot="ready-row"]'));
    await flush(20);
    await typeInto(countBox(), "6");
    await flush(700);
    assert.equal(refreshed, 1);
    assert.ok(
      /Alder Red/.test(slot("desktop-pane")?.getAttribute("aria-label") ?? ""),
    );
  });

  test("YC-15: one look-alike is one match, in the chip and the pane", async () => {
    const which = {
      ...drink("w1", "Gale Red", "c-home", 1, "SEVERAL_MATCHES"),
      reason: "WHICH_ONE",
      matchCount: 1,
    } as unknown as (typeof ASKING)[number];
    await show({
      drafts: [which, ...ASKING],
      many: {
        summary: {
          ...SUMMARY,
          total: 7,
          needs: [{ need: "SEVERAL_MATCHES", count: 1 }, ...SUMMARY.needs],
        },
      },
    });
    await click(chip("One match"));
    await click(document.querySelector('[data-slot="draft-row"]'));
    assert.match(
      slot("desktop-pane")?.getAttribute("aria-label") ?? "",
      /^Is this it\? Gale Red/,
    );
  });

  test("None of these, once it is answered; the draft stays in the pane", async () => {
    const which = {
      ...drink("w1", "Gale Red", "c-home", 1, "SEVERAL_MATCHES"),
      reason: "WHICH_ONE",
    } as unknown as (typeof ASKING)[number];
    answers = {
      WhichOne: [
        {
          itemOnboarding: {
            __typename: "ItemOnboarding",
            id: "w1",
            status: "COMPLETED",
            cellarId: "c-home",
            itemType: "WINE",
            displayName: "Gale Red",
            displayMaker: null,
            imageUrl: null,
            quantity: 1,
            candidates: {
              __typename: "OnboardingCandidateConnection",
              edges: [],
            },
          },
        },
      ],
      DraftNow: [{ itemOnboarding: { ...node(which).node, reopenCount: 0 } }],
      ResolveOnboardingCandidate: [
        {
          resolveItemOnboardingCandidate: {
            __typename: "ItemOnboardingCandidateResolution",
            item: null,
            onboarding: {
              __typename: "ItemOnboarding",
              id: "w1",
              status: "NEEDS_DETAILS",
              toFinishReason: "UNFINISHED",
            },
          },
        },
      ],
      NeedsDetailsDraftNow: [
        { itemOnboarding: { ...node(which).node, need: null } },
      ],
    };
    await show({
      drafts: [which, ...ASKING],
      many: {
        summary: {
          ...SUMMARY,
          total: 7,
          needs: [{ need: "SEVERAL_MATCHES", count: 1 }, ...SUMMARY.needs],
        },
      },
    });
    await click(chip("Several matches"));
    await click(document.querySelector('[data-slot="draft-row"]'));
    assert.equal(refreshed, 0);
    await click(named("None of these"));
    await flush(30);
    assert.equal(refreshed, 1);
    assert.ok(
      document.querySelector("#to-finish-name-w1"),
      "a draft to finish, still in the pane",
    );
  });
});
