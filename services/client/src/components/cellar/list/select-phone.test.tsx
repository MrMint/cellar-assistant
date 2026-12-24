/**
 * Selecting on a phone (Select-phone), mounted, against a server that keeps
 * batches: one write however many bottles, the ticks through a filter and a
 * page read again, Stop, Undo, and what is said when nothing was taken.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};
// A phone: no `min-width` query matches.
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

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace() {},
    refresh() {},
    back() {},
    prefetch() {},
  }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("next/image", () => ({
  default: (props: { alt: string }) => <span data-alt={props.alt} />,
}));

type Sent = { op: string; input: Record<string, unknown> };
const sent: Sent[] = [];
/** How the next batch goes: at once, part way and still going, or refused. */
let how: "done" | "running" | "refused" = "done";
/** Bottles that fail, and why. */
let fails: Record<string, string> = {};
/** The answer to the next write is lost: after it was taken, or before. */
let lose: "after" | "before" | null = null;
/** Nothing gets through. */
let down = false;
/** Holds back the answer to which bottles of a batch went. */
let split: Promise<void> | null = null;
let batch: Record<string, unknown> | null = null;
let went: string[] = [];
/** The one list, its rows' ids, its last edit and the one Undo took back. */
let hasList = true;
/** What the list is now, beside what is on it. */
let listNow: Record<string, unknown> = {};
let edits = 0;
const onList: string[] = [];
let seq = 0;
let redo: number | null = null;
/** Rows someone else put on it, which an Undo leaves. */
let others: string[] = [];
const start = Date.now();
const answer = (op: string, variables: Record<string, unknown>): unknown => {
  const input = (variables.input ?? variables) as Record<string, unknown>;
  const action = {
    MoveBottles: "MOVE",
    FinishBottles: "FINISH",
    PutBackBottles: "PUT_BACK",
  }[op];
  if (action !== undefined) {
    if (how === "refused")
      return {
        answer: {
          __typename: "InternalError",
          message: "No",
          code: "INTERNAL",
        },
      };
    const ids = input.bottleIds as string[];
    went =
      how === "done"
        ? ids.filter((id) => fails[id] === undefined)
        : ids.slice(0, 1);
    const failed = ids.filter((id) => fails[id] !== undefined).length;
    batch = {
      __typename: "BottleBatch",
      id: input.batchId,
      action,
      status: how === "done" ? "COMPLETED" : "RUNNING",
      createdAt: new Date(start).toISOString(),
      finishedAt: how === "done" ? new Date(start).toISOString() : null,
      undoableUntil: new Date(start + 86_400_000).toISOString(),
      bottlesTotal: ids.length,
      bottlesDone: went.length,
      bottlesFailed: failed,
      bottlesSkipped: 0,
      bottlesUndone: 0,
      bottlesStayed: 0,
      drinksTotal: ids.length,
      drinksDone: went.length,
      draftsMade: 0,
      draftsStayed: 0,
      draftsToFinish: 0,
      stayedDraftCellars: { __typename: "BatchCellarConnection", edges: [] },
      locationsCleared: 0,
      checkInId: null,
      cellars: {
        edges: [
          {
            node: {
              bottles: ids.length,
              cellar: { __typename: "Cellar", id: "c2", name: "Lake House" },
            },
          },
        ],
      },
    };
    return { answer: batch };
  }
  switch (op) {
    case "StopBatch":
      batch = { ...batch, status: "STOPPED" };
      return { answer: batch };
    case "UndoBatch":
      batch = { ...batch, status: "UNDONE", bottlesUndone: went.length };
      return { answer: batch };
    case "ResumeBatch":
      went = [...went, ...Object.keys(fails)];
      batch = { ...batch, bottlesDone: went.length, bottlesFailed: 0 };
      return { answer: batch };
    case "BottleBatch":
      return { bottleBatch: batch?.id === variables.id ? batch : null };
    case "BatchEntries":
      return {
        bottleBatch: {
          __typename: "BottleBatch",
          id: batch?.id,
          entries: {
            totalCount: Object.keys(fails).length,
            pageInfo: { hasNextPage: false, endCursor: null },
            edges: Object.entries(fails).map(([id, code]) => ({
              node: {
                __typename: "BatchEntry",
                id: `e-${id}`,
                status: "FAILED",
                code,
                cellarItemId: id,
                draftId: null,
                rowIndex: null,
                bottles: 1,
              },
            })),
          },
        },
      };
    case "SelectBatchBottles":
      return {
        bottleBatch: {
          __typename: "BottleBatch",
          id: batch?.id,
          bottleIds: went,
        },
      };
    case "MyListOptionsPage":
      return {
        me: { __typename: "User", id: "me" },
        myTierLists: {
          __typename: "TierListConnection",
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: hasList
            ? [
                {
                  cursor: "1",
                  node: {
                    __typename: "TierList",
                    id: "tl",
                    name: "My beers",
                    listType: "beer",
                    createdById: "me",
                    itemCount: onList.length,
                    bands: { edges: [] },
                  },
                },
              ]
            : [],
        },
      };
    case "AddTierList":
      hasList = true;
      listNow = {
        name: input.name,
        description: input.description ?? null,
        privacy: input.privacy,
        ...listNow,
      };
      return { createTierList: { __typename: "TierList", id: "tl" } };
    case "AddItemsToTierList": {
      const ids = (input.entries as { tierListItemId: string }[]).map(
        (e) => e.tierListItemId,
      );
      if (!ids.every((id) => onList.includes(id))) {
        onList.push(...ids);
        seq += 1;
        edits += 1;
      }
      return {
        addTierListItems: {
          __typename: "AddTierListItemsPayload",
          skippedCount: 0,
          seq,
          added: { totalCount: ids.length, edges: [] },
        },
      };
    }
    case "UndoTierListEdit":
      if (redo === variables.expectedSeq)
        return {
          undoTierListEdit: {
            __typename: "ConflictError",
            code: "CONFLICT",
            reason: "TIER_LIST_HISTORY_MOVED",
            message: "moved",
          },
        };
      redo = variables.expectedSeq as number;
      onList.length = 0;
      onList.push(...others);
      return {
        undoTierListEdit: {
          __typename: "TierListHistoryStep",
          applied: {},
          history: {},
        },
      };
    case "TierListRedo":
      return {
        tierList: {
          __typename: "TierList",
          id: "tl",
          itemCount: onList.length,
          editHistory: {
            editCount: edits,
            redo: redo === null ? null : { seq: redo },
          },
          ...listNow,
        },
      };
    case "DeleteTierList":
      hasList = false;
      return { deleteTierList: { __typename: "DeletedTierList", id: "tl" } };
    case "CellarListMyReview":
      return {
        item: {
          __typename: "QueryItemSuccess",
          data: { __typename: "Beer", id: variables.itemId, myReview: null },
        },
      };
    case "AddItemReview":
      return {
        addItemReview: { __typename: "ItemReview", id: input.reviewId },
      };
    case "GetCellars":
      return {
        myCellars: {
          __typename: "CellarConnection",
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: [
            {
              node: {
                __typename: "Cellar",
                id: "c2",
                name: "Lake House",
                itemCounts: { total: 7 },
              },
            },
          ],
        },
      };
    default:
      return {};
  }
};
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const { query = "", variables = {} } = JSON.parse(
    String(init?.body ?? "{}"),
  ) as { query?: string; variables?: Record<string, unknown> };
  const op = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? "";
  if (query.trimStart().startsWith("mutation") || /\bmutation \w/.test(query))
    sent.push({
      op,
      input: (variables.input ?? variables) as Record<string, unknown>,
    });
  if (down) throw new TypeError("Failed to fetch");
  if (op === "SelectBatchBottles" && split !== null) await split;
  const write =
    /^((Move|Finish|PutBack)Bottles|AddItemsToTierList|UndoTierListEdit)$/.test(
      op,
    );
  const lost = write ? lose : null;
  if (write) lose = null;
  if (lost === "before") throw new TypeError("Failed to fetch");
  const data = answer(op, variables);
  if (lost === "after") throw new TypeError("Failed to fetch");
  return Response.json({ data });
}) as typeof fetch;

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { AllDiary } = await import("./AllDiary");
const { CellarList } = await import("./CellarList");
const { useDiaryPicks } = await import("./pick-context");
const { diaryTile } = await import("./picks");
type PickTile = ReturnType<typeof diaryTile>;
type Props = Parameters<typeof CellarList>[0];
type Bottle = Props["bottles"][number];

const bottle = (i: number, over: Partial<Bottle> = {}): Bottle => ({
  key: `b${i}`,
  itemId: `i${i}`,
  type: "BEER",
  name: `Demo Ale ${i}`,
  maker: "Demo Brewing",
  year: null,
  makerId: null,
  style: "Pale ale",
  photoUrl: null,
  photoPlaceholder: null,
  plate: null,
  rating: null,
  publicScore: null,
  publicCount: null,
  favorite: false,
  open: false,
  percent: 100,
  count: 1,
  match: null,
  note: null,
  noteDate: null,
  addedAt: null,
  href: `/cellars/c1/beers/b${i}`,
  ...over,
});
const three = [
  bottle(1),
  bottle(2),
  bottle(3, {
    type: "WINE",
    name: "Demo Red",
    count: 2,
    bottleIds: ["b3", "b4"],
  }),
];

let root: ReturnType<typeof createRoot>;
let client: InstanceType<typeof Client>;
const settle = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const draw = (over: Partial<Props> = {}) =>
  act(async () =>
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <NuqsTestingAdapter hasMemory>
            <CellarList
              source={{ kind: "cellar", id: "c1", name: "Home" }}
              bottles={three}
              bottleCount={4}
              capped={false}
              search=""
              status="in-cellar"
              statusCounts={{ "in-cellar": 4, finished: 0, all: 4 }}
              needsDetails={0}
              canEdit
              {...over}
            />
          </NuqsTestingAdapter>
        </TooltipProvider>
      </Provider>,
    ),
  );

beforeEach(async () => {
  window.localStorage.clear();
  sent.length = 0;
  how = "done";
  fails = {};
  lose = null;
  down = false;
  split = null;
  batch = null;
  hasList = true;
  listNow = {};
  edits = 0;
  others = [];
  onList.length = 0;
  seq = 0;
  redo = null;
  client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    // As the app does: each call finds the fetch of its moment.
    fetch: (...args) => globalThis.fetch(...args),
  });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await draw();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const slot = (name: string) =>
  document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
const tap = async (el: HTMLElement | null | undefined) => {
  assert.ok(el, "it is there to tap");
  await act(async () => el.click());
  await settle();
};
const named = (name: RegExp) =>
  [...document.querySelectorAll<HTMLElement>("button")].find((b) =>
    name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  );
const box = (key: string) =>
  document.querySelector<HTMLInputElement>(
    `[data-key="${key}"] input[type="checkbox"]`,
  );
const head = () => slot("cellar-select-head")?.querySelector("h1")?.textContent;
const batches = () =>
  sent.filter((s) => /^(Move|Finish|PutBack)Bottles$/.test(s.op));

const diaryEntry = (id: string) =>
  ({
    id,
    emptyAt: "2026-03-03T12:00:00Z",
    openAt: null,
    log: null,
    cell: {
      type: "WINE",
      item: { id, itemId: `i-${id}`, name: `Demo Reserva ${id}` },
      bottle: { openAt: null, emptyAt: "2026-03-03T12:00:00Z" },
    },
    cellar: { id: "c2", name: "Lake House" },
  }) as unknown as Parameters<typeof AllDiary>[0]["entries"][number];

describe("the way to import a spreadsheet (R-388)", () => {
  test("⋯ leads there, into this cellar", async () => {
    pushed.length = 0;
    await tap(slot("cellar-more"));
    assert.match(slot("cellar-more-edit")?.textContent ?? "", /Edit cellar/);
    await tap(slot("cellar-more-import"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    assert.deepEqual(pushed, ["/add/import?mode=import&cellar=c1&from=cellar"]);
  });

  test("not where you may not add", async () => {
    await draw({ canEdit: false, ownerName: "Sam" });
    assert.equal(slot("cellar-more"), null);
  });
});

describe("selecting on a phone", () => {
  test("Select is beside the name; the head and the bar take their places", async () => {
    assert.equal(slot("cellar-select-head"), null);
    await tap(slot("cellar-select"));
    assert.equal(head(), "Select bottles");
    assert.ok(slot("cellar-select-bar")?.hasAttribute("data-tabbar-away"));
    // Nothing ticked: one button, and no number to act on.
    assert.equal(slot("cellar-select-all")?.textContent, "Select all 4");
    assert.equal(slot("cellar-select-finish"), null);
    await tap(box("b3"));
    // A ×2 tile is two bottles.
    assert.equal(head(), "2 selected");
    assert.equal(slot("cellar-select-finish")?.textContent, "Finish 2");
    assert.equal(slot("cellar-select-move")?.textContent, "Move 2");
    await tap(named(/^Stop selecting$/));
    assert.equal(slot("cellar-select-head"), null);
    assert.equal(document.activeElement, slot("cellar-select"));
  });

  test("a friend's cellar has no Select", async () => {
    await draw({ canEdit: false, ownerName: "Sam" });
    assert.equal(slot("cellar-select"), null);
  });

  test("ticks stay through a page read again, and a bottle that went loses its own", async () => {
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    assert.equal(head(), "4 selected");
    assert.equal(slot("cellar-select-clear")?.textContent, "Clear");
    // A search the page was read with: the rest are only out of sight.
    await draw({ bottles: [bottle(1)], search: "ale 1" });
    assert.equal(head(), "4 selected");
    assert.match(slot("cellar-select-head")?.textContent ?? "", /1 shown here/);
    // The whole list, without b2: poured somewhere else.
    await draw({ bottles: three.filter((b) => b.key !== "b2") });
    assert.equal(head(), "3 selected");
  });

  test("Finish is one write for them all; its Undo is one more", async () => {
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(slot("cellar-select-finish"));
    assert.equal(batches().length, 1);
    assert.deepEqual(batches()[0]?.input.bottleIds, ["b1", "b2", "b3", "b4"]);
    // They went: selecting is over, and what happened stands with its Undo.
    assert.equal(slot("cellar-select-head"), null);
    assert.match(slot("cellar-select-dock")?.textContent ?? "", /Finished 4/);
    await tap(named(/^Undo/));
    assert.equal(sent.at(-1)?.op, "UndoBatch");
    assert.match(slot("cellar-select-dock")?.textContent ?? "", /4/);
  });

  test("a finished bottle is not finished again", async () => {
    await draw({
      status: "all",
      bottles: [
        bottle(1, {
          bottles: [
            {
              id: "b1",
              finished: true,
              location: null,
              open: false,
              percent: 0,
              drinkBy: null,
              due: null,
            },
          ],
        }),
        bottle(2),
      ],
    });
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    assert.equal(slot("cellar-select-finish")?.hasAttribute("disabled"), true);
    await tap(box("b2"));
    assert.equal(slot("cellar-select-finish")?.textContent, "Finish 1");
    await tap(slot("cellar-select-finish"));
    assert.deepEqual(batches()[0]?.input.bottleIds, ["b2"]);
    // The one it left alone is still ticked.
    assert.equal(head(), "1 selected");
  });

  test("a move that takes a while says so, and Stop leaves the rest ticked", async () => {
    how = "running";
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(slot("cellar-select-move"));
    await tap(slot("cellar-select-target"));
    assert.equal(batches().length, 1);
    assert.equal(batches()[0]?.input.cellarId, "c2");
    // Nothing else can be tapped, before anything is said of it.
    assert.ok(slot("cellar-list-page")?.hasAttribute("inert"));
    await settle(1_100);
    assert.equal(head(), "Moving 4 to Lake House");
    assert.equal(named(/^Stop selecting$/), undefined);
    await tap(named(/^Stop/));
    await settle();
    assert.equal(head(), "3 selected");
    assert.match(slot("cellar-select-head")?.textContent ?? "", /not moved/);
    assert.equal(box("b1"), null, "only what was left is shown");
    assert.ok(box("b3"));
    // R-416: undone, it left nothing over: the whole list, the same ticks.
    await tap(named(/^Undo/));
    await settle();
    assert.ok(box("b1"), "the one that went is on show again");
    assert.ok(slot("cellar-list-toolbar"));
    assert.equal(head(), "3 selected");
  });

  test("refused: nothing changed, the ticks stay, Try again is the same batch", async () => {
    how = "refused";
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-finish"));
    assert.equal(head(), "1 selected");
    assert.match(
      slot("cellar-select-dock")?.textContent ?? "",
      /Couldn’t finish them\s*Nothing has changed/,
    );
    how = "done";
    await tap(named(/^Try again$/));
    assert.equal(batches().length, 2);
    assert.equal(batches()[0]?.input.batchId, batches()[1]?.input.batchId);
  });

  test("Finished: a box on each row, and Put back takes them out of the diary", async () => {
    await draw({
      source: { kind: "all", cellars: [{ id: "c2", name: "Lake House" }] },
      status: "finished",
      statusCounts: { "in-cellar": 4, finished: 2, all: 6 },
      bottles: [],
      body: <AllDiary entries={["f1", "f2"].map(diaryEntry)} timeZone="UTC" />,
    });
    const rows = () =>
      document.querySelectorAll('[data-slot="diary-entry"]').length;
    await tap(slot("cellar-select"));
    assert.equal(slot("cellar-select-all")?.textContent, "Select all 2");
    await tap(
      document.querySelector<HTMLElement>(
        'input[aria-label^="Select Demo Reserva f1 in Lake House"]',
      ),
    );
    assert.equal(head(), "1 selected");
    assert.equal(slot("cellar-select-move"), null);
    await tap(slot("cellar-select-put-back"));
    assert.deepEqual(batches()[0]?.input.bottleIds, ["f1"]);
    assert.equal(rows(), 1);
    await tap(named(/^Undo/));
    assert.equal(rows(), 2);
  });
});

const dock = () => slot("cellar-select-dock")?.textContent ?? "";
const ids = (at: number) => batches()[at]?.input.bottleIds;

describe("Try again does what is ticked now (R-354, R-357)", () => {
  test("refused: other ticks are a new act, and the button says how many", async () => {
    how = "refused";
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(slot("cellar-select-finish"));
    how = "done";
    await tap(box("b1"));
    assert.equal(named(/^Try again$/), undefined);
    const again = [...document.querySelectorAll("button")].filter(
      (b) => b.textContent === "Finish 3",
    );
    // The line's, and the bar's own.
    assert.equal(again.length, 2);
    await tap(again[0]);
    assert.deepEqual(ids(1), ["b2", "b3", "b4"]);
    assert.notEqual(batches()[1]?.input.batchId, batches()[0]?.input.batchId);
  });

  test("refused: the same bottles ticked again are the same batch, from the bar too", async () => {
    how = "refused";
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(box("b2"));
    await tap(slot("cellar-select-finish"));
    how = "done";
    await tap(box("b1"));
    await tap(box("b1"));
    assert.ok(named(/^Try again$/));
    await tap(slot("cellar-select-finish"));
    assert.equal(batches()[1]?.input.batchId, batches()[0]?.input.batchId);
    assert.deepEqual(ids(1), ids(0));
  });

  test("refused: its line can be put away, and goes with Select", async () => {
    how = "refused";
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-finish"));
    assert.match(dock(), /Nothing has changed/);
    await tap(named(/^Close$/));
    assert.doesNotMatch(dock(), /Nothing has changed/);
    await tap(slot("cellar-select-finish"));
    assert.match(dock(), /Nothing has changed/);
    await tap(named(/^Stop selecting$/));
    assert.doesNotMatch(document.body.textContent ?? "", /Nothing has changed/);
  });

  test("part failure: Try again is that batch; with other ticks, a new act without the ones that went", async () => {
    fails = { b2: "INTERNAL", b3: "INTERNAL" };
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(slot("cellar-select-finish"));
    assert.equal(head(), "2 selected", "b1 and b4 went");
    assert.ok(named(/^Try again$/));
    await tap(box("b2"));
    assert.equal(named(/^Try again$/), undefined);
    fails = {};
    await tap(named(/^Finish 1$/));
    assert.deepEqual(ids(1), ["b3"]);
    assert.equal(
      sent.some((s) => s.op === "ResumeBatch"),
      false,
    );
  });

  test("part failure: the same ticks go on with the batch", async () => {
    fails = { b2: "INTERNAL" };
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(slot("cellar-select-finish"));
    await tap(named(/^Try again$/));
    assert.equal(sent.at(-1)?.op, "ResumeBatch");
    assert.equal(batches().length, 1);
    assert.equal(slot("cellar-select-head"), null, "they all went");
  });
});

describe("a bottle that no longer exists (R-360)", () => {
  test("leaves the list and the ticks, and is said to be gone", async () => {
    fails = { b1: "INTERNAL", b2: "NOT_FOUND" };
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(slot("cellar-select-finish"));
    assert.equal(head(), "1 selected");
    assert.ok(box("b1"));
    assert.equal(box("b2"), null);
    assert.match(document.body.textContent ?? "", /1 is no longer there/);
  });

  test("all that failed is gone: no Try again that does nothing", async () => {
    fails = { b2: "NOT_FOUND" };
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(box("b2"));
    await tap(slot("cellar-select-finish"));
    assert.equal(slot("cellar-select-head"), null);
    assert.equal(named(/^Try again$/), undefined);
    assert.match(document.body.textContent ?? "", /no longer there/);
  });

  test("the only one is gone: said, and it can be put away", async () => {
    fails = { b1: "NOT_FOUND" };
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-finish"));
    assert.match(document.body.textContent ?? "", /no longer there/);
    assert.equal(named(/^Try again$/), undefined);
    await tap(named(/^Close$/));
    assert.doesNotMatch(document.body.textContent ?? "", /no longer there/);
  });
});

describe("a lost answer is not a refusal (R-356)", () => {
  const finishTwo = async () => {
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(box("b2"));
    await tap(slot("cellar-select-finish"));
  };

  test("the write was taken: its result, with Undo, and no second write", async () => {
    lose = "after";
    await finishTwo();
    await settle();
    assert.match(dock(), /Finished 2/);
    assert.ok(named(/^Undo/));
    assert.equal(batches().length, 1);
  });

  test("the write never came: the server says so, and only then has nothing changed", async () => {
    lose = "before";
    await finishTwo();
    await settle();
    assert.match(dock(), /Couldn’t finish them\s*Nothing has changed/);
    await tap(named(/^Try again$/));
    assert.equal(batches()[1]?.input.batchId, batches()[0]?.input.batchId);
    assert.match(dock(), /Finished 2/);
  });

  test("offline: it could not be reached; back online its real result shows by itself", async () => {
    lose = "after";
    const reach = globalThis.fetch;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      try {
        return await reach(...args);
      } finally {
        down = true;
      }
    }) as typeof fetch;
    try {
      await finishTwo();
      assert.match(
        dock(),
        /Couldn’t reach the server\s*Checking if they were finished/,
      );
      assert.doesNotMatch(dock(), /Nothing has changed/);
      assert.ok(named(/^Try again$/));
    } finally {
      globalThis.fetch = reach;
    }
    down = false;
    await settle(2_100);
    assert.match(dock(), /Finished 2/);
    assert.equal(batches().length, 1);
  });

  test("offline, other ticks: what became of the first act is asked before another is sent", async () => {
    down = true;
    await finishTwo();
    assert.match(dock(), /Couldn’t reach the server/);
    await tap(box("b2"));
    down = false;
    await tap(slot("cellar-select-finish"));
    await settle();
    assert.deepEqual(ids(1), ["b1"]);
    assert.notEqual(batches()[1]?.input.batchId, batches()[0]?.input.batchId);
  });
});

describe("a press on others while an answer is lost (R-381)", () => {
  /** b1 is finished, its answer is lost, and b2 is ticked in its place. */
  const loseTheFirst = async () => {
    lose = "after";
    const reach = globalThis.fetch;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      try {
        return await reach(...args);
      } finally {
        down = true;
      }
    }) as typeof fetch;
    try {
      await tap(slot("cellar-select"));
      await tap(box("b1"));
      await tap(slot("cellar-select-finish"));
    } finally {
      globalThis.fetch = reach;
    }
    assert.match(dock(), /Couldn’t reach the server/);
    await tap(named(/^Stop selecting$/));
    await tap(slot("cellar-select"));
    await tap(box("b2"));
  };
  const untaken = /1 not finished: the answer for the ones before hadn’t come/;

  test("still offline: it says it wasn't done and why, and goes on saying it beside the first one's result", async () => {
    await loseTheFirst();
    await tap(slot("cellar-select-finish"));
    assert.match(dock(), untaken);
    down = false;
    await settle(2_100);
    assert.match(dock(), /Finished 1/);
    assert.ok(named(/^Undo/), "the first can be undone");
    assert.match(dock(), untaken);
    assert.equal(batches().length, 1);
    // Still ticked, so one more press does it.
    await tap(slot("cellar-select-finish"));
    assert.deepEqual(ids(1), ["b2"]);
    assert.doesNotMatch(dock(), /not finished/);
  });

  test("just back online: the first one's result, and what wasn't done", async () => {
    await loseTheFirst();
    down = false;
    await tap(slot("cellar-select-finish"));
    await settle();
    assert.match(dock(), /Finished 1/);
    assert.ok(named(/^Undo/));
    assert.match(dock(), untaken);
  });

  test("bottles the first act had already taken are not said to be left", async () => {
    await loseTheFirst();
    await tap(box("b1"));
    await tap(slot("cellar-select-finish"));
    assert.match(dock(), untaken);
    down = false;
    await settle(2_100);
    assert.match(dock(), /Finished 1/);
    assert.match(dock(), untaken);
  });

  test("a move not made says where to; it goes when the result is closed", async () => {
    await loseTheFirst();
    down = false;
    await tap(slot("cellar-select-move"));
    await settle(100);
    await tap(slot("cellar-select-target"));
    await settle();
    assert.match(dock(), /Finished 1/);
    assert.match(dock(), /1 not moved to Lake House: /);
    await tap(named(/^(Close|Dismiss)/));
    assert.doesNotMatch(dock(), /not moved/);
  });
});

describe("Finished is counted once (R-355, R-358, R-361)", () => {
  const finished = (
    entries: readonly ReturnType<typeof diaryEntry>[],
    over: Partial<Props> = {},
  ) =>
    draw({
      source: { kind: "all", cellars: [{ id: "c2", name: "Lake House" }] },
      status: "finished",
      statusCounts: { "in-cellar": 4, finished: entries.length, all: 7 },
      bottles: [],
      body: <AllDiary entries={entries} timeZone="UTC" />,
      ...over,
    });
  const row = (id: string) =>
    document.querySelector<HTMLInputElement>(
      `input[aria-label^="Select Demo Reserva ${id} in Lake House"]`,
    );
  const all = () => slot("cellar-select-all")?.textContent;
  type Entry = ReturnType<typeof diaryEntry>;
  const f = ["f1", "f2", "f3"].map(diaryEntry);
  const [f1, f2, f3] = f as [Entry, Entry, Entry];

  test("one put back is off the count once, before and after the page is read again", async () => {
    await finished(f);
    await tap(slot("cellar-select"));
    await tap(row("f1"));
    await tap(slot("cellar-select-put-back"));
    await tap(slot("cellar-select"));
    assert.equal(all(), "Select all 2");
    await finished([f2, f3]);
    assert.equal(all(), "Select all 2");
    await tap(row("f2"));
    await tap(row("f3"));
    assert.equal(slot("cellar-select-clear")?.textContent, "Clear");
  });

  test("one finished again is on show again", async () => {
    await finished(f);
    await tap(slot("cellar-select"));
    await tap(row("f1"));
    await tap(slot("cellar-select-put-back"));
    await finished([f2, f3]);
    const again = {
      ...f1,
      emptyAt: "2026-04-04T12:00:00Z",
      cell: {
        ...f1.cell,
        bottle: { openAt: null, emptyAt: "2026-04-04T12:00:00Z" },
      },
    } as unknown as Entry;
    await finished([again, f2, f3]);
    await tap(slot("cellar-select"));
    assert.ok(row("f1"));
    assert.equal(all(), "Select all 3");
  });

  test("ending Select cancels a Select all still reading", async () => {
    let answerAll = () => {};
    const readAll = () =>
      new Promise<readonly PickTile[]>((resolve) => {
        answerAll = () => resolve(f.map((e) => diaryTile(e.cell, "c2")));
      });
    const page = {};
    const tiles = [diaryTile(f1.cell, "c2")];
    const diary = { tiles, total: 3, page, readAll };
    const Paged = () => {
      useDiaryPicks(diary);
      return null;
    };
    await finished(f, { body: <Paged /> });
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await tap(named(/^Stop selecting$/));
    await act(async () => answerAll());
    await settle();
    assert.equal(slot("cellar-select-head"), null, "it stays ended");
    // And it can be asked for again.
    await tap(slot("cellar-select"));
    await tap(slot("cellar-select-all"));
    await act(async () => answerAll());
    await settle();
    assert.equal(head(), "3 selected");
  });

  test("under a search the button counts the ticks on show, and Clear drops only those", async () => {
    await finished(f);
    await tap(slot("cellar-select"));
    await tap(row("f1"));
    await finished([f2, f3], { search: "reserva" });
    assert.equal(all(), "Select all 2");
    await tap(slot("cellar-select-all"));
    assert.equal(head(), "3 selected");
    assert.equal(slot("cellar-select-clear")?.textContent, "Clear");
    await tap(slot("cellar-select-clear"));
    assert.equal(head(), "1 selected", "the one out of sight stays");
    assert.equal(all(), "Select all 2");
  });

  /** A diary of these, of which only the first `drawn` rows are loaded. */
  const paged = (of: readonly Entry[], drawn: number) => {
    const tiles = of.map((e) => diaryTile(e.cell, "c2"));
    const diary = {
      tiles: tiles.slice(0, drawn),
      total: of.length,
      page: {},
      readAll: async () => tiles,
    };
    const Paged = () => {
      useDiaryPicks(diary);
      return null;
    };
    return <Paged />;
  };

  test("Clear drops the finished ones not loaded too, and leaves those from In cellar (R-382)", async () => {
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(box("b2"));
    const home = {
      source: { kind: "cellar", id: "c1", name: "Home" },
    } as const;
    await finished(f, { ...home, body: paged(f, 1) });
    await tap(slot("cellar-select-all"));
    assert.equal(head(), "5 selected");
    await tap(slot("cellar-select-clear"));
    assert.equal(head(), "2 selected");
    assert.equal(all(), "Select all 3");
  });

  describe("whatever comes first, the page or which ones went (R-384)", () => {
    const six = ["f1", "f2", "f3", "f4", "f5", "f6"].map(diaryEntry);
    const left = six.slice(2);
    const late = () => {
      let come = () => {};
      split = new Promise((resolve) => {
        come = resolve;
      });
      return async () => {
        await act(async () => come());
        await settle();
      };
    };

    test("all of it loaded", async () => {
      fails = { f3: "INTERNAL" };
      const come = late();
      await finished(six);
      await tap(slot("cellar-select"));
      for (const id of ["f1", "f2", "f3"]) await tap(row(id));
      await tap(slot("cellar-select-put-back"));
      await finished(left);
      await come();
      await tap(named(/^Stop selecting$/));
      await tap(slot("cellar-select"));
      assert.equal(all(), "Select all 4");
    });

    test("some of it not loaded", async () => {
      fails = { f3: "INTERNAL" };
      const come = late();
      await finished(six, { body: paged(six, 2) });
      await tap(slot("cellar-select"));
      await tap(slot("cellar-select-all"));
      await tap(slot("cellar-select-put-back"));
      const more = ["f3", "f7", "f8"].map(diaryEntry);
      await finished(more, { body: paged(more, 1) });
      await come();
      await tap(named(/^Stop selecting$/));
      await tap(slot("cellar-select"));
      assert.equal(all(), "Select all 3");
    });

    test("the rest put back on Try again, after the page came", async () => {
      fails = { f3: "INTERNAL" };
      await finished(six, { body: paged(six, 2) });
      await tap(slot("cellar-select"));
      await tap(slot("cellar-select-all"));
      await tap(slot("cellar-select-put-back"));
      const more = ["f7", "f8", "f3"].map(diaryEntry);
      await finished(more, { body: paged(more, 1) });
      await tap(named(/^Try again$/));
      await tap(slot("cellar-select"));
      // f3 isn't loaded, and only it is still in the total.
      assert.equal(all(), "Select all 2");
    });
  });
});

describe("selecting leaves the list where it was (R-362, R-365)", () => {
  const realRect = Element.prototype.getBoundingClientRect;
  let scroller: HTMLElement;
  // The title row (200) stands over the tiles, and goes while selecting.
  beforeEach(() => {
    const host = document.body.firstElementChild;
    assert.ok(host instanceof HTMLElement);
    scroller = host;
    scroller.setAttribute("data-app-scroller", "");
    Element.prototype.getBoundingClientRect = function rect(this: Element) {
      const at = /^cellar-tile-b(\d)$/.exec(this.id)?.[1];
      const over = slot("cellar-select-head") === null ? 200 : 0;
      const top =
        at === undefined ? 0 : over + Number(at) * 300 - scroller.scrollTop;
      if (this === scroller) return new DOMRect(0, 0, 390, 844);
      // The Added today rail's tiles have no id, and stand over the list.
      if (this.closest('[data-slot="cellar-added-today-tile"]') !== null)
        return new DOMRect(0, 265 - scroller.scrollTop, 100, 300);
      return new DOMRect(0, top, 100, at === undefined ? 0 : 300);
    };
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = realRect;
  });

  test("Select, then ✕: the tile in view stays in view, and focus does not scroll", async () => {
    const focused: (FocusOptions | undefined)[] = [];
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function on(this: HTMLElement, options) {
      if (this.dataset.slot === "cellar-select") focused.push(options);
      focus.call(this, options);
    };
    try {
      scroller.scrollTop = 700;
      await tap(slot("cellar-select"));
      assert.equal(scroller.scrollTop, 500);
      await tap(named(/^Stop selecting$/));
      assert.equal(scroller.scrollTop, 700);
      assert.deepEqual(focused, [{ preventScroll: true }]);
    } finally {
      HTMLElement.prototype.focus = focus;
    }
  });

  test("an act that takes the last tick leaves it there too", async () => {
    scroller.scrollTop = 700;
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-finish"));
    assert.equal(slot("cellar-select-head"), null);
    assert.equal(scroller.scrollTop, 700);
  });

  const peekAt = async (link: HTMLElement | null) => {
    assert.ok(link);
    await act(async () => {
      link.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          isPrimary: true,
          pointerType: "touch",
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    await tap(slot("cellar-peek-select"));
    assert.equal(head(), "1 selected");
  };

  test("Select from a peek keeps that bottle where it was", async () => {
    scroller.scrollTop = 700;
    await peekAt(document.querySelector('[data-key="b2"] a'));
    assert.equal(scroller.scrollTop, 500);
  });

  test("Select from a peek in Added today brings the ticked bottle to where it was held (R-383)", async () => {
    await draw({
      bottles: [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
        bottle(i, i === 8 ? { addedAt: new Date().toISOString() } : {}),
      ),
    });
    await peekAt(
      document.querySelector(
        '[data-slot="cellar-added-today-tile"] [data-key="b8"] a',
      ),
    );
    assert.equal(slot("cellar-added-today"), null);
    assert.equal(box("b8")?.checked, true);
    // The tile is 2400 down the list; the one held stood at 265.
    assert.equal(scroller.scrollTop, 2_400 - 265);
  });

  test("at the top it stays at the top", async () => {
    await tap(slot("cellar-select"));
    await tap(named(/^Stop selecting$/));
    assert.equal(scroller.scrollTop, 0);
  });
});

describe("Add to list, its answer lost (R-412)", () => {
  const adds = () =>
    sent
      .filter((s) => s.op === "AddItemsToTierList")
      .map((s) =>
        (s.input.entries as { tierListItemId: string }[]).map(
          (e) => e.tierListItemId,
        ),
      );
  const addTwo = async (cut = false) => {
    await draw({
      bottles: [bottle(1, { rating: 4 }), bottle(2, { rating: 3 })],
    });
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(box("b2"));
    await tap(slot("cellar-select-list"));
    await settle();
    down = cut;
    await tap(slot("cellar-select-list-target"));
    await settle();
  };

  for (const at of ["after", "before"] as const)
    test(`lost ${at} the list had it: added once, with Undo`, async () => {
      lose = at;
      await addTwo();
      assert.match(dock(), /Added 2 to My beers/);
      assert.ok(named(/^Undo/));
      assert.equal(onList.length, 2);
      assert.equal(adds().length, 2);
      assert.deepEqual(adds()[0], adds()[1]);
    });

  test("nothing gets through: Try again, and the list chosen again, send the same ids", async () => {
    await addTwo(true);
    assert.match(dock(), /Couldn’t reach the server\s*They may be on My beers/);
    assert.equal(named(/^Undo/), undefined);
    assert.equal(head(), "2 selected");
    await tap(named(/^Try again$/));
    await tap(named(/^Close$/));
    down = false;
    await tap(slot("cellar-select-list"));
    await settle();
    await tap(slot("cellar-select-list-target"));
    await settle();
    assert.match(dock(), /Added 2 to My beers/);
    assert.equal(new Set(adds().flat()).size, 2);
  });

  test("an Undo whose answer is lost is off the list, and says so", async () => {
    await addTwo();
    lose = "after";
    await tap(named(/^Undo/));
    await settle();
    assert.match(dock(), /Taken off My beers/);
    assert.equal(onList.length, 0);
  });

  test("that Undo pressed twice at once asks as often as pressed once", async () => {
    await addTwo();
    lose = "after";
    const undo = named(/^Undo/);
    assert.ok(undo);
    await act(async () => {
      undo.click();
      undo.click();
    });
    await settle();
    // The lost one and its one retry.
    assert.equal(sent.filter((s) => s.op === "UndoTierListEdit").length, 2);
    assert.match(dock(), /Taken off My beers/);
  });

  test("no list of the kind: New list makes one, and they go on it (YB-12)", async () => {
    hasList = false;
    await draw({ bottles: [bottle(1, { rating: 4 })] });
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-list"));
    await settle();
    await tap(slot("cellar-select-new-list"));
    await settle(100);
    await tap(named(/^Create list$/));
    await settle(100);
    assert.match(dock(), /Added 1 to My beers/);
    assert.equal(onList.length, 1);
  });

  test("R-626: New list is offered under the lists there are", async () => {
    await draw({ bottles: [bottle(1, { rating: 4 })] });
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-list"));
    await settle();
    assert.ok(slot("cellar-select-list-target"), "the list there is");
    await tap(slot("cellar-select-new-list"));
    await settle(100);
    assert.ok(named(/^Create list$/));
  });

  const makeOne = async () => {
    hasList = false;
    await draw({ bottles: [bottle(1, { rating: 4 })] });
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-list"));
    await settle();
    await tap(slot("cellar-select-new-list"));
    await settle(100);
    await tap(named(/^Create list$/));
    await settle(100);
    assert.match(dock(), /Added 1 to My beers/);
  };
  const deletes = () => sent.filter((s) => s.op === "DeleteTierList").length;

  test("Undo takes the list made in the same step away too (R-617)", async () => {
    await makeOne();
    await tap(named(/^Undo/));
    await settle();
    assert.equal(deletes(), 1);
    assert.match(dock(), /Deleted My beers/);
  });

  for (const [what, change] of [
    ["something else is on it", () => (others = ["theirs"])],
    ["it was edited since", () => (edits += 2)],
    ["it was renamed since", () => (listNow = { ...listNow, name: "Mine" })],
    [
      "it was shared since",
      () => (listNow = { ...listNow, privacy: "PUBLIC" }),
    ],
  ] as const)
    test(`but not when ${what}`, async () => {
      await makeOne();
      change();
      await tap(named(/^Undo/));
      await settle();
      assert.equal(deletes(), 0);
      assert.match(dock(), /Taken off My beers/);
    });

  test("a list that was there before stays", async () => {
    await addTwo();
    await tap(named(/^Undo/));
    await settle();
    assert.equal(deletes(), 0);
    assert.match(dock(), /Taken off My beers/);
  });
});

describe("Add to list with nothing rated (R-615)", () => {
  test("offers to rate one, then the lists for it", async () => {
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(box("b2"));
    await tap(slot("cellar-select-list"));
    await settle();
    await tap(named(/^Rate Demo Ale 1$/));
    await settle(100);
    const choices = slot("cellar-rate-choices");
    assert.ok(choices);
    assert.equal(slot("cellar-select-list-sheet"), null);
    await tap(
      [...choices.querySelectorAll<HTMLElement>("button, input")].at(-1),
    );
    await settle(100);
    assert.equal(sent.filter((s) => s.op === "AddItemReview").length, 1);
    // Both are still ticked, and the rated one can go on a list now.
    assert.equal(head(), "2 selected");
    assert.match(
      slot("cellar-select-list-sheet")?.textContent ?? "",
      /1 goes in, 1 isn’t rated/,
    );
    assert.ok(slot("cellar-select-list-target"));
  });

  test("put away without stars, the ticks stay and nothing is written", async () => {
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    await tap(slot("cellar-select-list"));
    await settle();
    await tap(slot("cellar-select-rate"));
    await settle(100);
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await settle(100);
    assert.equal(slot("cellar-rate-choices"), null);
    assert.equal(slot("cellar-select-list-sheet"), null);
    assert.equal(head(), "1 selected");
    assert.equal(sent.length, 0);
  });
});

describe("a second tap after the bar has gone (R-414)", () => {
  const press = async (el: Element, x: number) => {
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: x,
      clientY: 800,
    });
    await act(async () => el.dispatchEvent(event));
    await settle();
    return event;
  };

  test("lands on nothing; a tap elsewhere, or a later one, does", async () => {
    const tab = document.createElement("button");
    let opened = 0;
    tab.onclick = () => {
      opened += 1;
    };
    document.body.append(tab);
    await tap(slot("cellar-select"));
    await tap(box("b1"));
    const finish = slot("cellar-select-finish");
    assert.ok(finish);
    await press(finish, 300);
    assert.equal(slot("cellar-select-bar"), null);
    await press(tab, 304);
    assert.equal(opened, 0);
    await press(tab, 60);
    assert.equal(opened, 1);
    await settle(550);
    await press(tab, 304);
    assert.equal(opened, 2);
  });

  test("Select all, tapped twice, opens nothing of the actions", async () => {
    await tap(slot("cellar-select"));
    const all = slot("cellar-select-all");
    assert.ok(all);
    await press(all, 200);
    const finish = slot("cellar-select-finish");
    assert.ok(finish);
    await press(finish, 200);
    assert.equal(batches().length, 0);
  });

  test("R-562: what stands there takes a tap once it has been read", async () => {
    await tap(slot("cellar-select"));
    const all = slot("cellar-select-all");
    assert.ok(all);
    await press(all, 200);
    await settle(320);
    const clear = slot("cellar-select-clear");
    assert.ok(clear);
    await press(clear, 200);
    assert.equal(head(), "Select bottles");
  });

  test("R-562: Select all takes a tap right after Back and Select", async () => {
    await tap(slot("cellar-select"));
    const all = slot("cellar-select-all");
    assert.ok(all);
    await press(all, 200);
    await settle(320);
    // The phone's Back, which is no tap.
    await act(async () => {
      window.history.back();
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await settle();
    const select = slot("cellar-select");
    assert.ok(select);
    await press(select, 20);
    const again = slot("cellar-select-all");
    assert.ok(again);
    await press(again, 200);
    assert.notEqual(head(), "Select bottles");
  });

  test("two boxes ticked quickly are two ticks", async () => {
    await tap(slot("cellar-select"));
    for (const key of ["b1", "b1"]) {
      const el = box(key);
      assert.ok(el);
      await press(el, 100);
    }
    assert.equal(head(), "Select bottles");
  });
});

test("the search has a row of its own while it is typed in (R-415)", async () => {
  const input = document.querySelector<HTMLInputElement>(
    '[data-slot="cellar-list-toolbar"] input[type="search"]',
  );
  assert.ok(input);
  // LB33: the whole row, at every phone width.
  const box = input.closest(".basis-29");
  const field = () => box?.className.split(" ");
  assert.ok(
    field()?.includes("has-[input:not(:placeholder-shown)]:basis-full"),
  );
  assert.ok(!field()?.includes("basis-full"));
  await act(async () => input.focus());
  assert.ok(field()?.includes("basis-full"));
  // Focus going to Arrange moves nothing from under the finger.
  await act(async () => slot("cellar-arrange")?.focus());
  assert.ok(field()?.includes("basis-full"));
  await act(async () => (document.activeElement as HTMLElement).blur());
  assert.ok(!field()?.includes("basis-full"));
});
