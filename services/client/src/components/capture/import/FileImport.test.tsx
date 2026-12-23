/**
 * Finish-many's import, rendered over a server that behaves as the batch
 * contract says: rows are collected by page under one id and start with the
 * last, the same id again stores nothing twice, and the batch goes on, stops
 * and is undone by itself.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const went: string[] = [];
mock.module("next/navigation", () => ({
  usePathname: () => "/add/import",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push: (href: string) => went.push(href),
    replace: (href: string) => went.push(href),
    back: () => went.push("back"),
  }),
}));
type Toast = { title: string; opts: Record<string, unknown> };
const toasts: Toast[] = [];
const realNotify = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...realNotify,
  notify: (title: string, opts: Record<string, unknown> = {}) => {
    toasts.push({ title, opts });
  },
}));
let refreshes = 0;
mock.module("@/hooks/useBackgroundRefresh", () => ({
  useBackgroundRefresh: () => () => {
    refreshes += 1;
  },
}));
let wide = false;
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => wide,
  breakpointUp: () => "(min-width: 900px)",
}));
const auth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({
    session: { user: { id: "viewer-1" } },
    status: "ready",
    refresh: async () => {},
  }),
}));

type Row = {
  rowIndex: number;
  name?: string;
  itemId?: string;
  itemType?: string;
  style?: string;
  vintage?: number;
  nonVintage?: boolean;
  quantity: number;
  askWhichOne?: boolean;
};
type Batch = {
  id: string;
  /** An import, unless it says otherwise. */
  action?: string;
  cellarId: string;
  status: string;
  pages: Map<number, Row[]>;
  /** How many of its rows have been written. */
  written: number;
  failed: number[];
};
const isDraft = (row: Row) =>
  row.itemId === undefined &&
  (row.name === undefined ||
    row.askWhichOne === true ||
    row.itemType === undefined ||
    (row.itemType === "WINE" &&
      (row.style === undefined ||
        (row.vintage === undefined && row.nonVintage !== true))));

const server = {
  batches: new Map<string, Batch>(),
  calls: [] as { batchId: string; page: number; rows: Row[] }[],
  matches: [] as { cellarId: string; rows: { name: string }[] }[],
  /** Rows written the moment a batch starts. */
  speed: Number.POSITIVE_INFINITY,
  verdict: (_name: string): Record<string, unknown> => ({ status: "NEW" }),
  /** Fails the import call before, or after, the server has taken it. */
  /** Rows of the next batch that can't go in. */
  failing: [] as number[],
  /** Drafts the next Undo leaves: changed since. */
  stayed: 0,
  drop: null as null | "before" | "after",
  offline: false,
  refuse: null as null | Record<string, unknown>,
  refuseMatches: null as null | Record<string, unknown>,
};
const rowsIn = (batch: Batch) =>
  [...batch.pages.entries()].sort(([a], [b]) => a - b).flatMap(([, r]) => r);
const quantityOf = (rows: Row[]) => rows.reduce((n, r) => n + r.quantity, 0);

const fieldsOf = (batch: Batch) => {
  const rows = rowsIn(batch);
  const failed = rows.filter((r) => batch.failed.includes(r.rowIndex));
  const written = rows
    .slice(0, batch.written)
    .filter((r) => !failed.includes(r));
  const bottles = (list: Row[]) => quantityOf(list.filter((r) => !isDraft(r)));
  const undone = batch.status === "UNDONE";
  return {
    __typename: "BottleBatch",
    id: batch.id,
    action: batch.action ?? "IMPORT",
    status: batch.status,
    createdAt: new Date().toISOString(),
    finishedAt: null,
    undoableUntil: new Date(Date.now() + 3_600_000).toISOString(),
    bottlesTotal: bottles(rows),
    bottlesDone: undone ? 0 : bottles(written),
    bottlesFailed: bottles(failed),
    bottlesSkipped: 0,
    bottlesUndone: undone ? bottles(written) : 0,
    bottlesStayed: 0,
    drinksTotal: rows.length,
    drinksDone: written.length,
    draftsMade: undone ? 0 : written.filter(isDraft).length,
    draftsStayed: undone ? server.stayed : 0,
    draftsToFinish: undone ? server.stayed : 0,
    stayedDraftCellars: { __typename: "BatchCellarConnection", edges: [] },
    locationsCleared: 0,
    checkInId: null,
    cellars: {
      edges: [
        {
          node: {
            bottles: bottles(written),
            cellar: {
              __typename: "Cellar",
              id: batch.cellarId,
              name:
                batch.cellarId === "home" ? "Home Cellar" : "Basement Racks",
            },
          },
        },
      ],
    },
  };
};
const moveOn = (batch: Batch) => {
  batch.written = Math.min(rowsIn(batch).length, batch.written + server.speed);
  batch.status =
    batch.written === rowsIn(batch).length
      ? batch.failed.length > 0
        ? "FAILED"
        : "COMPLETED"
      : "RUNNING";
};

const options = (...values: string[]) => ({
  __typename: "ReferenceRowConnection",
  pageInfo: { hasNextPage: false, endCursor: null },
  edges: values.map((value) => ({ node: { value, comment: null } })),
});

const answerTo = (query: string, vars: Record<string, unknown>): unknown => {
  if (/importMatches\(/.test(query)) {
    const rows = vars.rows as { rowIndex: number; name: string }[];
    server.matches.push({ cellarId: String(vars.cellarId), rows });
    if (server.refuseMatches) return { importMatches: server.refuseMatches };
    return {
      importMatches: {
        __typename: "ImportMatches",
        totalCount: rows.length,
        matches: {
          edges: rows.map(({ rowIndex, name }) => {
            const said = server.verdict(name);
            return {
              node: {
                rowIndex,
                inCellar: 0,
                draftWaiting: false,
                ...said,
                candidates: {
                  edges:
                    said.status === "NEW"
                      ? []
                      : [
                          {
                            node: {
                              itemId: `item-${name}`,
                              name,
                              itemType: "WINE",
                              vintage: null,
                              maker: "Bodega Norton",
                              score: 1,
                            },
                          },
                        ],
                },
              },
            };
          }),
        },
      },
    };
  }
  if (/importBottles\(/.test(query)) {
    const { batchId, cellarId, rows, page, last } = vars.input as {
      batchId: string;
      cellarId: string;
      rows: Row[];
      page: number;
      last: boolean;
    };
    server.calls.push({ batchId, page, rows });
    if (server.refuse) return { answer: server.refuse };
    const batch = server.batches.get(batchId) ?? {
      id: batchId,
      cellarId,
      status: "COLLECTING",
      pages: new Map(),
      written: 0,
      failed: server.failing,
    };
    server.batches.set(batchId, batch);
    if (batch.status === "COLLECTING") {
      batch.pages.set(page, rows);
      if (last) moveOn(batch);
    }
    return { answer: fieldsOf(batch) };
  }
  const id = String(vars.id);
  const batch = server.batches.get(id);
  if (/stopBatch\(/.test(query) && batch) {
    batch.status = "STOPPED";
    return { answer: fieldsOf(batch) };
  }
  if (/resumeBatch\(/.test(query) && batch) {
    batch.failed = [];
    server.speed = Number.POSITIVE_INFINITY;
    moveOn(batch);
    return { answer: fieldsOf(batch) };
  }
  if (/undoBatch\(/.test(query) && batch) {
    batch.status = "UNDONE";
    return { answer: fieldsOf(batch) };
  }
  if (/lastBatch\(/.test(query)) {
    const newest = [...server.batches.values()]
      .filter(
        ({ status, action = "IMPORT" }) =>
          !["COLLECTING", "UNDONE"].includes(status) &&
          (vars.actions as string[]).includes(action),
      )
      .at(-1);
    return {
      me: {
        __typename: "Viewer",
        id: "viewer-1",
        lastBatch: newest === undefined ? null : fieldsOf(newest),
      },
    };
  }
  if (/entries\(/.test(query)) {
    if (batch === undefined) return { bottleBatch: null };
    const rows = (vars.status as string[]).includes("FAILED")
      ? rowsIn(batch).filter((r) => batch.failed.includes(r.rowIndex))
      : rowsIn(batch).slice(batch.written);
    return {
      bottleBatch: {
        __typename: "BottleBatch",
        id,
        entries: {
          totalCount: rows.length,
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: rows.slice(0, 100).map((r) => ({
            node: {
              __typename: "BatchEntry",
              id: `e-${r.rowIndex}`,
              status: "PENDING",
              code: "UNKNOWN_STYLE",
              cellarItemId: null,
              draftId: null,
              rowIndex: r.rowIndex,
              bottles: r.quantity,
            },
          })),
        },
      },
    };
  }
  if (/bottleBatch\(/.test(query)) {
    if (batch?.status === "RUNNING") moveOn(batch);
    return { bottleBatch: batch === undefined ? null : fieldsOf(batch) };
  }
  if (/wineStyle/.test(query)) {
    const none = options();
    return {
      country: none,
      wineStyle: options("RED", "WHITE", "SPARKLING"),
      wineVariety: none,
      beerStyle: options("IPA"),
      spiritType: options("WHISKEY", "GIN"),
      coffeeCultivar: none,
      sakeCategory: none,
      sakeType: options("junmai"),
      sakeRiceVariety: none,
      teaCategory: options("oolong"),
    };
  }
  return {};
};

const { cacheExchange, Client, fetchExchange } = await import("@urql/core");
const client = new Client({
  url: "http://test.invalid/graphql",
  preferGetMethod: false,
  exchanges: [cacheExchange, fetchExchange],
  fetch: (async (_url: unknown, init?: RequestInit) => {
    if (server.offline) throw new Error("offline");
    const { query, variables } = JSON.parse(String(init?.body));
    const isImport = /importBottles\(/.test(query);
    if (isImport && server.drop === "before") throw new Error("lost");
    const data = answerTo(query, variables);
    if (isImport && server.drop === "after") throw new Error("lost");
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch,
});

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { ImportScreen } = await import("./ImportScreen");

const CELLARS = [
  { id: "basement", name: "Basement Racks" },
  { id: "home", name: "Home Cellar", home: true },
];

const settle = (ms = 20) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const page = () => document.body.textContent ?? "";
const nameOf = (el: Element) =>
  el.getAttribute("aria-label") ?? el.textContent ?? "";
const all = (name: RegExp, role = "button") =>
  [...document.body.querySelectorAll(role)].filter((el) =>
    name.test(nameOf(el)),
  );
const button = (name: RegExp): HTMLElement => {
  const [found] = all(name);
  assert.ok(found, `no button ${name}: ${all(/./).map(nameOf).join(" | ")}`);
  return found as HTMLElement;
};
const click = async (name: RegExp) => {
  await act(async () => button(name).click());
  await settle();
};

describe("importing a file", () => {
  let root: ReturnType<typeof createRoot>;
  const open = async (carried?: string) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() =>
      root.render(
        <Provider value={client as never}>
          <ImportScreen
            mode="import"
            cellars={CELLARS}
            carriedCellarId={carried}
          />
        </Provider>,
      ),
    );
    await settle();
  };
  /** The page goes away as a closed tab's does, and opens again. */
  const reopen = async (carried?: string) => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    await open(carried);
  };
  const load = async (text: string | Uint8Array, name = "cellar.csv") => {
    const input =
      document.body.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(input);
    Object.defineProperty(input, "files", {
      value: [new File([text as BlobPart], name)],
      configurable: true,
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle(30);
  };

  beforeEach(() => {
    Object.assign(server, {
      batches: new Map(),
      calls: [],
      matches: [],
      speed: Number.POSITIVE_INFINITY,
      verdict: () => ({ status: "NEW" }),
      failing: [],
      stayed: 0,
      drop: null,
      offline: false,
      refuse: null,
      refuseMatches: null,
    });
    went.length = 0;
    toasts.length = 0;
    refreshes = 0;
    wide = false;
    sessionStorage.clear();
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  const MIXED =
    "Name,Kind,Year,Qty\nAlpha,Red,2016,6\nBeta,Red,2016,2\nGamma,Red,2016,3\nDelta,,2016,1\nEcho,Red,,1\n";
  const mixed = (name: string) =>
    name === "Alpha"
      ? { status: "MATCH" }
      : name === "Beta"
        ? { status: "MATCH", inCellar: 2 }
        : { status: "NEW" };

  test("rows are sorted, counted and added in one press, yours left out", async () => {
    server.verdict = mixed;
    await open("someone-elses");
    await load(MIXED);
    assert.equal(server.matches[0]?.cellarId, "home");
    const tabs = [...document.body.querySelectorAll('[role="radio"]')].map(
      (el) => el.textContent,
    );
    assert.deepEqual(tabs, ["Ready 2", "You have 1", "Not ready 2"]);
    assert.match(page(), /1 new to the shared catalog · 2 go to To finish/);
    await click(/^Add 9 bottles to Home Cellar$/);
    assert.equal(server.calls.length, 1);
    assert.deepEqual(
      server.calls[0]?.rows.map((r) => r.rowIndex),
      [0, 2, 3, 4],
    );
    assert.match(page(), /9 bottles added/);
    assert.match(page(), /2 to finish/);
    assert.equal(refreshes, 1);
    // The one left out can still go in alone, and come back out.
    await click(/^1 left out/);
    await click(/^Add Beta$/);
    assert.equal(server.calls[1]?.rows[0]?.rowIndex, 1);
    assert.equal(toasts.at(-1)?.title, "Added Beta");
    await act(async () =>
      (toasts.at(-1)?.opts.undo as (() => void) | undefined)?.(),
    );
    await settle();
    button(/^Add Beta$/);
    await click(/^Done$/);
    assert.deepEqual(went, ["/cellars/home/items"]);
    assert.equal(sessionStorage.length, 0);
  });

  test("the box adds the ones you have too", async () => {
    server.verdict = mixed;
    await open();
    await load(MIXED);
    await click(/^Add 9 bottles/);
    // Undone, the rows are back, and another press is another import.
    await click(/^Undo/);
    assert.match(page(), /9 bottles taken out/);
    const box = document.body.querySelector<HTMLElement>('[role="checkbox"]');
    assert.ok(box);
    await act(async () => box.click());
    await click(/^Add 11 bottles to Home Cellar$/);
    assert.equal(server.calls.at(-1)?.rows.length, 5);
    assert.notEqual(server.calls[0]?.batchId, server.calls.at(-1)?.batchId);
  });

  test("a kind for all, then its style; Undo on the toast takes the pick back", async () => {
    await open();
    await load("Name,Year\nAlpha,2016\nBeta,2017\n");
    assert.match(page(), /No kind · 2/);
    button(/^Send 2 to To finish$/);
    await click(/^Kind for all$/);
    assert.match(page(), /Kind for 2 drinks/);
    await click(/^Wine$/);
    assert.match(page(), /Which wine\?/);
    await click(/^Red$/);
    button(/^Add 2 bottles to Home Cellar$/);
    assert.equal(toasts.at(-1)?.title, "Kind set for 2 drinks");
    await act(async () =>
      (toasts.at(-1)?.opts.undo as (() => void) | undefined)?.(),
    );
    await settle();
    button(/^Send 2 to To finish$/);
  });

  test("a year for one row, no vintage among them", async () => {
    await open();
    await load("Name,Kind\nAlpha,Red\n");
    await click(/^Year for Alpha$/);
    await click(/^No vintage$/);
    await click(/^Add 1 bottle to Home Cellar$/);
    assert.equal(server.calls[0]?.rows[0]?.nonVintage, true);
    assert.equal(server.calls[0]?.rows[0]?.style, "RED");
  });

  test("a year the file calls NV is asked for as one, a blank isn't (H-179)", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,NV\nBeta,Red,\nGamma,Red,2016\n");
    assert.deepEqual(
      ((server.matches.at(-1)?.rows ?? []) as Row[]).map((r) => r.nonVintage),
      [true, undefined, undefined],
    );
  });

  test("a file of drafts alone says so, and can be undone", async () => {
    await open();
    await load("Name\nAlpha\n\n");
    await click(/^Send 1 to To finish$/);
    assert.match(page(), /1 in To finish/);
    await click(/^Undo/);
    assert.equal([...server.batches.values()][0]?.status, "UNDONE");
    assert.match(page(), /Taken out of To finish/);
    button(/^Send 1 to To finish$/);
  });

  test("a file of drafts found again without it: its words, Undo, and what stayed (R-335, R-338)", async () => {
    await open();
    await load("Name\nAlpha\nBeta\n");
    await click(/^Send 2 to To finish$/);
    sessionStorage.clear();
    await reopen();
    button(/^Choose a file$/);
    assert.match(page(), /2 in To finish/);
    assert.doesNotMatch(page(), /bottles? added/);
    server.stayed = 1;
    await click(/^Undo, take the 2 back out of To finish$/);
    assert.match(page(), /Taken out of To finish/);
    assert.match(page(), /1 stayed, changed since/);
  });

  test("one that was stopped, found again without its file, goes on (R-335)", async () => {
    server.speed = 1;
    await open();
    await load("Name\nAlpha\nBeta\nGamma\n");
    await click(/^Send 3 to To finish$/);
    server.speed = 0;
    await click(/^Stop$/);
    sessionStorage.clear();
    await reopen();
    assert.doesNotMatch(page(), /0 of 0/);
    button(/^Undo, take the \d back out of To finish$/);
    await click(/^Send the rest$/);
    assert.match(page(), /3 in To finish/);
  });

  test("another maker's drink isn't this one, and is named (R-336)", async () => {
    server.verdict = () => ({ status: "CHECK" });
    await open();
    await load(
      "Name,Kind,Year,Winery\nReserva,Red,2016,Bodega\nPlain,Red,2016,\n",
    );
    assert.deepEqual(
      ((server.matches.at(-1)?.rows ?? []) as { maker?: string }[]).map(
        ({ maker }) => maker,
      ),
      ["Bodega", ""],
    );
    await click(/^Not ready/);
    assert.match(page(), /Looks like Reserva by Bodega Norton/);
    sessionStorage.clear();
    await reopen();
    await load("Name,Kind,Year\nReserva,Red,2016\n");
    assert.deepEqual(
      ((server.matches.at(-1)?.rows ?? []) as { maker?: string }[]).map(
        ({ maker }) => maker,
      ),
      [undefined],
    );
  });

  test("a year and a name no drink may have are said before it is sent (R-337)", async () => {
    await open();
    await load(
      `Name,Kind,Year\nAlpha,Red,2091\nBeta,Red,2016\n${"x".repeat(201)},Red,2016\n`,
    );
    button(/^Add 1 bottle/);
    await click(/^Not ready/);
    assert.match(page(), /No drink is from 2091/);
    assert.match(page(), /Name over 200 characters · 1/);
    await click(/^Year for all$/);
    await click(/^2016$/);
    button(/^Add (the )?2/);
  });

  test("a stopped file of drafts alone goes on (H-181)", async () => {
    server.speed = 1;
    await open();
    await load("Name\nAlpha\nBeta\nGamma\n");
    await click(/^Send 3 to To finish$/);
    server.speed = 0;
    await click(/^Stop$/);
    await click(/^Send the rest$/);
    assert.match(page(), /3 in To finish/);
  });

  const BIG = `Name,Kind,Year,Qty\n${Array.from({ length: 250 }, (_, i) => `Wine ${i},Red,2016,1`).join("\n")}\n`;

  test("a running import shows what is left, stops, and goes on", async () => {
    server.speed = 100;
    await open();
    await load(BIG);
    await click(/^Add 250 bottles/);
    assert.match(page(), /To Home Cellar/);
    assert.match(page(), /Adding \d+ of 250/);
    assert.match(page(), /You can leave\. It keeps going\./);
    assert.match(page(), /drinks left/);
    assert.equal(all(/^Change file$/).length, 0);
    server.speed = 0;
    await click(/^Stop$/);
    await click(/^Add the other \d+$/);
    assert.match(page(), /250 bottles added/);
  });

  test("closed while it runs: the tab opens on how far it is, and nothing is sent again", async () => {
    server.speed = 100;
    await open();
    await load(BIG);
    await click(/^Add 250 bottles/);
    const { length } = server.calls;
    server.speed = 0;
    await reopen();
    assert.match(page(), /Adding \d+ of 250/);
    assert.match(page(), /drinks left/);
    assert.equal(server.calls.length, length);
  });

  test("the app gone, another visit still finds it on the server", async () => {
    server.speed = 100;
    await open();
    await load(BIG);
    await click(/^Add 250 bottles/);
    server.speed = 0;
    sessionStorage.clear();
    await reopen();
    assert.match(page(), /Adding \d+ of 250/);
    assert.equal(all(/^Choose a file$/).length, 0);
  });

  for (const drop of ["before", "after"] as const) {
    test(`an answer lost ${drop} the server took the rows: Try again sends the same, once`, async () => {
      await open();
      await load("Name,Kind,Year\nAlpha,Red,2016\n");
      server.drop = drop;
      await click(/^Add 1 bottle/);
      server.drop = null;
      if (drop === "after") await reopen();
      if (drop === "before") await click(/^Try again$/);
      assert.match(page(), /1 bottle added/);
      assert.equal(server.batches.size, 1);
      assert.equal(new Set(server.calls.map((c) => c.batchId)).size, 1);
    });
  }

  test("pages that never reached the last one put nothing in: back to the rows, picks and all", async () => {
    await open();
    await load("Name,Year\nAlpha,2016\n");
    await click(/^Kind for all$/);
    await click(/^Beer$/);
    server.drop = "before";
    await click(/^Add 1 bottle/);
    server.drop = null;
    await reopen();
    assert.match(page(), /didn’t go through/);
    await click(/^Back to the rows$/);
    button(/^Add 1 bottle/);
    assert.match(page(), /Ready 1/);
  });

  test("found on return and undone, its line stays and says so", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    await click(/^Add 1 bottle/);
    sessionStorage.clear();
    await reopen();
    assert.match(page(), /1 bottle added/);
    button(/^Choose a file$/);
    await click(/^Undo/);
    assert.match(page(), /1 bottle taken out/);
  });

  test("no signal: Try again is there at once, not after a read that can't come", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    server.offline = true;
    await click(/^Add 1 bottle/);
    assert.match(page(), /didn’t go through/);
    server.offline = false;
    await click(/^Try again$/);
    assert.match(page(), /1 bottle added/);
    assert.equal(server.batches.size, 1);
  });

  test("an import the server no longer keeps is never sent again", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    await click(/^Add 1 bottle/);
    server.batches.clear();
    await reopen();
    assert.match(page(), /This import is over/);
    assert.equal(all(/^Try again$/).length, 0);
    await click(/^Import another file$/);
    button(/^Choose a file$/);
    assert.equal(server.calls.length, 1);
  });

  test("a refusal says why in our words, and keeps the rows", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    server.refuse = {
      __typename: "ConflictError",
      code: "CONFLICT",
      reason: "BATCH_RUNNING",
      message: "server words",
    };
    await click(/^Add 1 bottle/);
    // Nothing is found running, so nothing is said to be.
    assert.match(page(), /Another one was still going\. Try again\./);
    assert.doesNotMatch(page(), /server words/);
    server.refuse = null;
    await click(/^Add 1 bottle/);
    assert.match(page(), /1 bottle added/);
  });

  test("while another import runs, this file stays, and that one is named (R-390)", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    const other: Batch = {
      id: "other",
      cellarId: "basement",
      status: "RUNNING",
      pages: new Map([
        [
          0,
          [1, 2].map((rowIndex) => ({
            rowIndex,
            name: "X",
            itemType: "BEER",
            quantity: 4,
          })),
        ],
      ]),
      written: 1,
      failed: [],
    };
    server.batches.set("other", other);
    server.speed = 0;
    server.refuse = {
      __typename: "ConflictError",
      code: "CONFLICT",
      reason: "BATCH_RUNNING",
      message: "server words",
    };
    await click(/^Add 1 bottle/);
    await settle(50);
    assert.match(page(), /An import to Basement Racks is running/);
    assert.match(page(), /Adding 4 of 8 bottles/);
    assert.match(page(), /Yours hasn’t started/);
    assert.match(page(), /cellar\.csv/);
    button(/^Add 1 bottle/);
    // The page opened again keeps the file too.
    await reopen();
    await settle(50);
    assert.match(page(), /cellar\.csv/);
    assert.match(page(), /An import to Basement Racks is running/);
    // Over, and this one can start.
    await click(/^Stop$/);
    server.refuse = null;
    server.speed = Number.POSITIVE_INFINITY;
    assert.doesNotMatch(page(), /Basement Racks is running|hasn’t started/);
    await click(/^Add 1 bottle/);
    assert.match(page(), /1 bottle added/);
  });

  test("while To finish adds, it says so, and lets go when that ends (R-436)", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    server.batches.set("all", {
      id: "all",
      action: "CONFIRM_DRAFTS",
      cellarId: "home",
      status: "RUNNING",
      pages: new Map([
        [
          0,
          [1, 2].map((rowIndex) => ({
            rowIndex,
            name: "X",
            itemType: "BEER",
            quantity: 4,
          })),
        ],
      ]),
      written: 1,
      failed: [],
    });
    server.speed = 0;
    server.refuse = {
      __typename: "ConflictError",
      code: "CONFLICT",
      reason: "BATCH_RUNNING",
      message: "server words",
    };
    await click(/^Add 1 bottle/);
    await settle(50);
    assert.match(page(), /To finish is still adding\. Yours hasn’t started\./);
    assert.match(page(), /Adding 4 of 8 bottles/);
    assert.doesNotMatch(page(), /nother import/);
    assert.match(page(), /cellar\.csv/);
    // It ends by itself: the next look says so, with no press here.
    server.refuse = null;
    server.speed = Number.POSITIVE_INFINITY;
    await settle(2_300);
    assert.doesNotMatch(page(), /still adding|hasn’t started|Adding 4/);
    await click(/^Add 1 bottle/);
    assert.match(page(), /1 bottle added/);
  });

  test("another file goes to the cellar the page was opened from (R-435)", async () => {
    await open("home");
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    server.speed = 0;
    await click(/^Add 1 bottle/);
    await reopen("basement");
    server.speed = Number.POSITIVE_INFINITY;
    await settle(2_300);
    await click(/^Import another file$/);
    await load("Name,Kind,Year\nBeta,Red,2016\n");
    button(/^Add 1 bottle to Basement Racks$/);
  });

  test("with no such cellar, another file keeps the one picked (R-435)", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    await click(/^Add 1 bottle/);
    await reopen();
    await click(/^Import another file$/);
    await load("Name,Kind,Year\nBeta,Red,2016\n");
    button(/^Add 1 bottle to Home Cellar$/);
  });

  test("a file with no name column asks which one it is, and sends nothing (R-433)", async () => {
    await open();
    await load("Producer,Lot,Year,Kind,Qty\nNorton,Alpha,2016,Red,1\n");
    assert.match(page(), /Pick which column is the name\./);
    assert.doesNotMatch(page(), /No name|To finish/);
    assert.equal(server.matches.length, 0);
    const add = button(/^Add to Home Cellar$/);
    assert.equal(add.getAttribute("aria-disabled"), "true");
    await act(async () => add.click());
    assert.equal(server.calls.length, 0);
  });

  test("Add it puts in one you have already (R-434)", async () => {
    server.verdict = () => ({ status: "MATCH", inCellar: 2 });
    await open();
    await load("Name,Kind,Year,Qty\nAlpha,Red,2016,0\n");
    await click(/^Add Alpha$/);
    assert.equal(toasts.at(-1)?.title, "Alpha will be added");
    await click(/^Ready/);
    button(/^Leave out Alpha$/);
    await click(/^Add 1 bottle/);
    assert.equal(server.calls[0]?.rows.length, 1);
  });

  test("a row that says 0 is left out until it is added, and back (R-393)", async () => {
    await open();
    await load("Name,Kind,Qty\nAlpha,Beer,0\nBeta,Beer,lots\nGamma,Beer,2\n");
    button(/^Add 3 bottles/);
    assert.match(page(), /Nothing to check · 1/);
    await click(/^Leave out Beta$/);
    assert.equal(toasts.at(-1)?.title, "Beta left out");
    button(/^Add 2 bottles/);
    await click(/^Not ready/);
    assert.match(page(), /No bottles · 1/);
    assert.match(page(), /The file says “0”/);
    assert.doesNotMatch(page(), /Alpha\s*1 bottle/);
    assert.match(page(), /Left out · 1/);
    await click(/^Add Alpha$/);
    await click(/^Add Beta$/);
    button(/^Add 4 bottles/);
    await act(async () =>
      (toasts.at(-1)?.opts.undo as (() => void) | undefined)?.(),
    );
    await settle();
    button(/^Add the 3 ready$|^Add 3 bottles/);
  });

  test("a row with no name that waits already isn't sent again (R-394)", async () => {
    server.verdict = (name) =>
      name === "" ? { status: "NEW", draftWaiting: true } : { status: "NEW" };
    await open();
    await load("Name,Kind,Year\n,Red,2016\nBeta,Red,2016\n");
    await click(/^You have/);
    assert.match(page(), /Row 2/);
    assert.match(page(), /In To finish/);
    await click(/^Add 1 bottle/);
    assert.deepEqual(
      server.calls[0]?.rows.map(({ rowIndex }) => rowIndex),
      [1],
    );
  });

  test("a known kind asks for its style alone (R-396)", async () => {
    await open();
    await load("Name,Kind,Year\nAlpha,Wine,2016\nBeta,Skin wine,2016\n");
    assert.match(page(), /No style · 2/);
    assert.match(page(), /“Skin wine”/);
    assert.doesNotMatch(page(), /“Wine”/);
    await click(/^Style for all$/);
    assert.match(page(), /Style for 2 drinks/);
    await click(/^Red$/);
    assert.equal(toasts.at(-1)?.title, "Style set for 2 drinks");
    button(/^Add 2 bottles/);
  });

  test("nothing to check on what you have, and a touch screen drops nothing (R-396)", async () => {
    server.verdict = () => ({ status: "MATCH", inCellar: 2 });
    await open();
    assert.match(page(), /Choose a spreadsheet/);
    assert.doesNotMatch(page(), /Drop a spreadsheet/);
    await load("Dear Anna,\nThank you for the wine.\nJo\n", "note.txt");
    assert.match(page(), /note\.txt isn’t a table/);
    await load("Name,Kind,Qty\nAlpha,Beer,lots\nBeta,Beer,2\n");
    await click(/^You have/);
    assert.doesNotMatch(page(), /Check these|Nothing to check|reads as/);
  });

  test("rows that didn't go in say why, and Try again takes them", async () => {
    server.failing = [1];
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\nBeta,Red,2016\n");
    await click(/^Add 2 bottles/);
    assert.match(page(), /1 didn’t go in/);
    assert.match(page(), /Its style isn’t one of this kind’s/);
    await click(/^Try again$/);
    assert.match(page(), /2 bottles added/);
  });

  test("a check that failed asks again by hand, and never in the server's words", async () => {
    server.refuseMatches = {
      __typename: "ValidationError",
      code: "VALIDATION",
      message: "row 0: bad",
    };
    await open();
    await load("Name,Kind,Year\nAlpha,Red,2016\n");
    assert.match(page(), /Couldn’t check these against the catalog/);
    assert.doesNotMatch(page(), /row 0/);
    assert.equal(
      button(/^Add to Home Cellar$/).getAttribute("aria-disabled"),
      "true",
    );
    server.refuseMatches = null;
    await click(/^Try again$/);
    button(/^Add 1 bottle/);
  });

  test("a name over 500 characters is left out by its number, before and after", async () => {
    await open();
    await load(
      `Name,Kind,Year\nAlpha,Red,2016\n\n${"x".repeat(501)},Red,2016\n`,
    );
    assert.match(page(), /The name in row 4 is over 500 characters/);
    await click(/^Add 1 bottle/);
    assert.equal(server.calls[0]?.rows.length, 1);
    assert.match(page(), /The name in row 4 .* it was left out/);
  });

  test("counts and styles that aren't as written are first, and said", async () => {
    await open();
    await load("Name,Kind,Qty\nPlain,Beer,1\nMany,Beer,240\nOdd,Beer,1\n");
    assert.match(page(), /Check these · 1/);
    assert.match(page(), /“240” reads as 99/);
    assert.ok(page().lastIndexOf("Many") < page().lastIndexOf("Plain"));
  });

  test("a guessed column opens the fold and says Check this", async () => {
    await open();
    await load("Wine,When\nAlpha,2006\n");
    const fold = document.body.querySelector("[aria-expanded][aria-controls]");
    assert.equal(fold?.getAttribute("aria-expanded"), "true");
    assert.match(page(), /Check this · 2006/);
    assert.ok(button(/^Column 2, When, is Year, check this$/));
  });

  test("R-569: a first row that names no column can be made a drink, and undone", async () => {
    for (const desktop of [false, true]) {
      wide = desktop;
      await open();
      await load("Alpha\nBeta\nGamma\n");
      assert.match(page(), /2 rows/);
      await click(/^The first row is a drink$/);
      assert.match(page(), /3 rows/);
      assert.equal(all(/^The first row is a drink$/).length, 0);
      await act(async () =>
        (toasts.at(-1)?.opts.undo as (() => void) | undefined)?.(),
      );
      await settle();
      assert.match(page(), /2 rows/);
      await load("Wine\nBeta\nGamma\n");
      assert.equal(all(/^The first row is a drink$/).length, 0);
      act(() => root.unmount());
      document.body.innerHTML = "";
      sessionStorage.clear();
    }
    await open();
  });

  test("R-572: the dialog is never wider than the room beside the rail", async () => {
    wide = true;
    await open();
    await load("Wine\nBeta\nGamma\n");
    assert.match(
      document.body.querySelector('[role="dialog"]')?.className ?? "",
      /max-w-\[min\(1080px,calc\(100%-7\.5rem\)\)\]/,
    );
  });

  test("two bottle counts: the one taken says Check this, until it is picked over (R-470)", async () => {
    for (const desktop of [false, true]) {
      wide = desktop;
      await open();
      await load(
        "Numero;Birra;Tipologia;Quantità\n4;Alpha;Birra;3\n2;Beta;Birra;6\n",
      );
      button(/^Add 9/);
      assert.match(page(), desktop ? /Check thisQuantità/ : /Check this · 3/);
      const menu = button(/^Column 1, Numero, is Skip this column$/);
      assert.ok(button(/^Column 4, Quantità, is Bottles, check this$/));
      await act(async () => {
        menu.focus();
        menu.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      });
      const bottles = [
        ...document.body.querySelectorAll<HTMLElement>('[role^="menuitem"]'),
      ].find((item) => item.textContent === "Bottles");
      await act(async () => bottles?.click());
      await settle();
      button(/^Add 6/);
      assert.doesNotMatch(page(), /Check this/);
      act(() => root.unmount());
      document.body.innerHTML = "";
      sessionStorage.clear();
    }
    await open();
  });

  test("R-602: a column to check says its own name whole, on a line of its own", async () => {
    wide = true;
    await open();
    await load("Name,Kind,Cases\nAlpha,Beer,2\nBeta,Beer,5\n");
    const head = document.body.querySelectorAll("thead tr")[1]?.children[2];
    assert.match(head?.querySelector("b")?.className ?? "", /\bblock\b/);
    assert.equal(head?.querySelector("[title]")?.textContent, "Cases");
    assert.doesNotMatch(head?.className ?? "", /truncate/);
  });

  test("R-598: name, maker and status keep their width and stay in view; the rest scroll", async () => {
    wide = true;
    await open();
    await load(
      "Type,Name,Country,Producer,Year,Style,Price,Rack,Bought,Notes,Qty\nWine,Alpha,Italy,Bodega Uno,2016,Red,54,A1,2022,Keep,3\n",
    );
    const table = document.body.querySelector("table");
    assert.ok(table);
    const widths = [...table.querySelectorAll("col")].map(
      (col) => col.style.width,
    );
    assert.equal(widths.length, 12);
    // Only the last takes what is left, and the table is never narrower
    // than its columns.
    assert.ok(widths.slice(0, -1).every((width) => /rem|var/.test(width)));
    assert.match(table.style.minWidth, /--w-status/);
    const isPinned = (cell: Element) =>
      cell.className.split(" ").includes("sticky");
    for (const row of table.querySelectorAll("tr")) {
      assert.deepEqual(
        [...row.children].flatMap((cell, at) => (isPinned(cell) ? [at] : [])),
        [1, 3, 11],
      );
    }
    const cells = table.querySelectorAll<HTMLElement>("tbody td");
    // The maker stands after the name at the left, and before Status.
    assert.match(cells[3]?.style.left ?? "", /--w-name/);
    assert.match(cells[1]?.style.right ?? "", /--w-status.*--w-maker/);
  });

  test("R-598: a header reached by the keyboard is scrolled clear of the pinned columns", async () => {
    wide = true;
    await open();
    await load("Name,Producer,Kind,Qty,Rack\nAlpha,Uno,Beer,2,A1\n");
    const header = document.body.querySelectorAll<HTMLElement>(
      "thead tr:first-child button",
    )[4];
    assert.ok(header);
    const asked: unknown[] = [];
    header.scrollIntoView = (options) => void asked.push(options);
    act(() => header.focus());
    assert.deepEqual(asked, [{ block: "nearest", inline: "nearest" }]);
  });

  test("R-603: coffee and tea are added in bags, a mixed file in bottles", async () => {
    await open();
    await load("Name,Kind,Qty\nAlpha,Coffee,2\n");
    button(/^Add 2 bags to Home Cellar$/);
    await load("Name,Kind,Qty\nAlpha,Coffee,1\n");
    button(/^Add 1 bag to Home Cellar$/);
    await load("Name,Kind,Qty\nAlpha,Coffee,2\nBeta,Beer,2\n");
    button(/^Add 4 bottles to Home Cellar$/);
  });

  test("no bottle count is said, and a column picked for it counts (R-459)", async () => {
    for (const desktop of [false, true]) {
      wide = desktop;
      await open();
      await load("Name,Kind,Wo\nAlpha,Beer,6\nBeta,Beer,2\n");
      assert.match(page(), /No bottle count: 1 for each row/);
      button(/^Add 2/);
      const pick = button(/^Pick a column$/);
      await act(async () => {
        pick.focus();
        pick.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      });
      const items = [
        ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ];
      assert.deepEqual(
        items.map((item) => item.textContent),
        ["Kind", "Wo"],
      );
      await act(async () => items[1]?.click());
      await settle();
      assert.doesNotMatch(page(), /No bottle count/);
      button(/^Add 8/);
      act(() => root.unmount());
      document.body.innerHTML = "";
      sessionStorage.clear();
    }
    await open();
    await load("Brauerei,Name,Typ,Anzahl\nAugustiner,Edelstoff,Bier,6\n");
    assert.doesNotMatch(page(), /No bottle count/);
    button(/^Add 6/);
  });

  test("files: a Windows-1252 one, a semicolon one, and one that isn't text", async () => {
    await open();
    await load(new Uint8Array([78, 97, 109, 101, 10, 67, 226, 116, 101, 10]));
    assert.match(page(), /Câte/);
    await load("Name;Kind;Qty\nAlpha;Beer;2\n");
    button(/^Add 2 bottles/);
    await load("%PDF-1.7", "list.pdf");
    assert.match(page(), /list\.pdf is a PDF/);
  });

  test("R-515: the Columns fold opens for the file that needs it, and only it", async () => {
    const opened = () => button(/^Columns/).getAttribute("aria-expanded");
    const clear = "Name,Kind,Qty\nAlpha,Beer,4\nBeta,Beer,2\nGamma,Beer,9\n";
    const doubt = "Name,Kind,Qty\nAlpha,Beer,1\nBeta,Beer,2\nGamma,Beer,3\n";
    await open();
    await load(clear);
    assert.equal(opened(), "false");
    await load(doubt, "other.csv");
    assert.equal(opened(), "true");
    assert.match(page(), /Check this/);
    await load(clear);
    assert.equal(opened(), "false");
  });

  test("on a desktop: one table under its column menus, All first, a pick in its cell", async () => {
    wide = true;
    server.verdict = mixed;
    await open();
    await load(MIXED);
    const tabs = [...document.body.querySelectorAll('[role="radio"]')];
    assert.equal(tabs[0]?.textContent, "All 5");
    assert.equal(tabs[0]?.getAttribute("aria-checked"), "true");
    const rows = [...document.body.querySelectorAll("tbody tr")];
    assert.equal(rows.length, 5);
    assert.match(rows[1]?.textContent ?? "", /2 in Home Cellar/);
    assert.match(rows[0]?.textContent ?? "", /In the catalog/);
    const cell = rows[3]?.querySelectorAll("td")[1];
    assert.equal(cell?.querySelector("button")?.textContent, "Kind");
    assert.ok(button(/^Column 1, Name, is Name$/).className.includes("h-11"));
  });
});
