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

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push() {},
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
let batch: Record<string, unknown> | null = null;
let went: string[] = [];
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
    went = how === "done" ? ids : ids.slice(0, 1);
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
      bottlesFailed: 0,
      bottlesSkipped: 0,
      bottlesUndone: 0,
      bottlesStayed: 0,
      drinksTotal: ids.length,
      drinksDone: went.length,
      draftsMade: 0,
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
    case "BottleBatch":
      return { bottleBatch: batch };
    case "SelectBatchBottles":
      return {
        bottleBatch: {
          __typename: "BottleBatch",
          id: batch?.id,
          bottleIds: went,
        },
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
  return Response.json({ data: answer(op, variables) });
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
  batch = null;
  client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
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
