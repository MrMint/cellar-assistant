/**
 * The batch writes and what they drop from the cache, through the real client
 * (`makeApiClient`: graphcache, its schema and its updates) over a stubbed
 * transport.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSchema, isObjectType } from "graphql";
import { MyBottleCountsQuery } from "@/components/item/fragments";
import { AllBottlesCountsQuery, CellarOpenCountsQuery } from "./all-bottles.ts";
import {
  addBottles,
  type BottleBatch,
  BottleBatchQuery,
  checkInNewDrink,
  confirmDrafts,
  finishBottles,
  IDS_PER_CALL,
  importBottles,
  LastBatchQuery,
  moveBottles,
  putBackBottles,
  resumeBatch,
  setBatchBottleCount,
  setDrafts,
  stopBatch,
  undoBatch,
} from "./batch.ts";
import { LISTS_OF } from "./batch-lists.ts";
import { graphql } from "./graphql.ts";
import { ToFinishSummaryQuery } from "./to-finish.ts";
import { DrinkTonightQuery, skipTonight } from "./tonight.ts";
import { makeApiClient } from "./urql-client.ts";

const batch = (over: Record<string, unknown> = {}) => ({
  __typename: "BottleBatch",
  id: "b1",
  action: "MOVE",
  status: "COMPLETED",
  createdAt: "2026-12-22T15:12:00Z",
  finishedAt: null,
  undoableUntil: null,
  bottlesTotal: 3,
  bottlesDone: 3,
  bottlesFailed: 0,
  bottlesSkipped: 0,
  bottlesUndone: 0,
  bottlesStayed: 0,
  drinksTotal: 0,
  drinksDone: 0,
  draftsMade: 0,
  draftsStayed: 0,
  draftsToFinish: 0,
  stayedDraftCellars: { __typename: "BatchCellarConnection", edges: [] },
  locationsCleared: 0,
  checkInId: null,
  cellars: {
    __typename: "BatchCellarConnection",
    edges: [
      {
        __typename: "BatchCellarEdge",
        node: {
          __typename: "BatchCellar",
          bottles: 3,
          cellar: { __typename: "Cellar", id: "lake", name: "Lake House" },
        },
      },
    ],
  },
  ...over,
});
const refusal = (reason: string) => ({
  __typename: "ConflictError",
  code: "CONFLICT",
  reason,
  retryAt: null,
  message: "no",
});

const COUNTS = Object.fromEntries(
  ["beer", "wine", "spirit", "coffee", "sake", "tea", "total"].map((k) => [
    k,
    1,
  ]),
);
/** The reads beside the batch, as the server would answer them. */
const READS: Record<string, unknown> = {
  AllBottlesCounts: {
    me: {
      __typename: "Viewer",
      id: "me",
      collectionStats: {
        __typename: "CollectionStats",
        cellarCount: 2,
        openCount: 1,
        itemCounts: { __typename: "ItemTypeCounts", ...COUNTS },
        openCounts: { __typename: "ItemTypeCounts", ...COUNTS },
      },
    },
  },
  ToFinishSummary: {
    toFinishSummary: {
      __typename: "ToFinishSummary",
      total: 0,
      readyDrinks: 0,
      readyBottles: 0,
      newDrinks: 0,
      cellars: { __typename: "BatchCellarConnection", edges: [] },
      needs: { __typename: "DraftNeedCountConnection", edges: [] },
    },
  },
  DrinkTonight: {
    me: {
      __typename: "Viewer",
      id: "me",
      drinkTonight: {
        __typename: "DrinkTonight",
        skipped: 0,
        picks: { __typename: "DrinkTonightPickConnection", edges: [] },
      },
    },
  },
};

type Sent = {
  name: string;
  // biome-ignore lint/suspicious/noExplicitAny: whatever the write sent
  variables: Record<string, any>;
};
/**
 * A browser's client. Without a `window` its `ssrExchange` is the server's,
 * which keeps every result and answers a dropped read itself.
 */
const inBrowser = <T>(make: () => T): T => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    value: globalThis,
    configurable: true,
  });
  try {
    return make();
  } finally {
    if (had) Object.defineProperty(globalThis, "window", had);
    else Reflect.deleteProperty(globalThis, "window");
  }
};

/** A client whose writes answer with `answer`, in turn. */
const clientOf = (
  answer: (call: Sent, n: number) => unknown,
  { offline = false } = {},
) => {
  const sent: Sent[] = [];
  const { client } = inBrowser(() =>
    makeApiClient({
      fetch: (async (_url: unknown, init: { body: string }) => {
        if (offline) throw new TypeError("Failed to fetch");
        const { query, variables } = JSON.parse(init.body);
        const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
        const call = { name, variables };
        sent.push(call);
        return new Response(
          JSON.stringify({
            data: READS[name] ?? answer(call, sent.length - 1),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as unknown as typeof fetch,
    }),
  );
  return {
    client,
    sent,
    count: (n: string) => sent.filter((s) => s.name === n).length,
  };
};
const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
const collecting = ({ variables }: Sent) => ({
  answer: batch({ status: variables.input.last ? "RUNNING" : "COLLECTING" }),
});

describe("a long selection goes in pages", () => {
  test("1,000 ids a call, one batchId, the last one starts it", async () => {
    const { client, sent } = clientOf(collecting);
    const result = await moveBottles(client, {
      batchId: "b1",
      cellarId: "lake",
      bottleIds: ids(2_300),
    });
    expect(result.ok && result.data.status).toBe("RUNNING");
    expect(
      sent.map(({ variables: { input } }) => [
        input.batchId,
        input.cellarId,
        input.page,
        input.last,
        input.bottleIds.length,
        input.bottleIds[0],
      ]),
    ).toEqual([
      ["b1", "lake", 0, false, 1_000, "i0"],
      ["b1", "lake", 1, false, 1_000, "i1000"],
      ["b1", "lake", 2, true, 300, "i2000"],
    ]);
  });

  test("exactly one page is one call", async () => {
    const { client, sent } = clientOf(collecting);
    await finishBottles(client, {
      batchId: "b1",
      bottleIds: ids(IDS_PER_CALL),
    });
    expect(sent.map(({ variables }) => variables.input.last)).toEqual([true]);
  });

  test("100 rows a call for an import", async () => {
    const { client, sent } = clientOf(collecting);
    await importBottles(client, {
      batchId: "b1",
      cellarId: "lake",
      rows: ids(250).map((name, rowIndex) => ({ name, rowIndex, quantity: 1 })),
    });
    expect(
      sent.map(({ variables: { input } }) => [input.rows.length, input.last]),
    ).toEqual([
      [100, false],
      [100, false],
      [50, true],
    ]);
  });

  test("a page that is refused ends it, with its reason", async () => {
    const { client, sent } = clientOf((call, n) =>
      n === 1 ? { answer: refusal("BATCH_RUNNING") } : collecting(call),
    );
    const result = await putBackBottles(client, {
      batchId: "b1",
      bottleIds: ids(2_500),
    });
    expect(sent.length).toBe(2);
    expect(result.ok ? null : result.error.reason).toBe("BATCH_RUNNING");
  });

  test("sent again after its last answer was lost: it runs, no page follows", async () => {
    const { client, sent } = clientOf(() => ({
      answer: batch({ status: "RUNNING" }),
    }));
    const result = await finishBottles(client, {
      batchId: "b1",
      bottleIds: ids(2_500),
    });
    expect(result.ok).toBe(true);
    expect(sent.length).toBe(1);
  });
});

describe("every write answers the batch, or a typed failure", () => {
  const item = { id: "w1", type: "WINE" } as const;
  type C = ReturnType<typeof clientOf>["client"];
  const WRITES: Record<string, (client: C) => ReturnType<typeof undoBatch>> = {
    AddBottles: (c) =>
      addBottles(c, { batchId: "b1", cellarId: "lake", item, quantity: 6 }),
    MoveBottles: (c) =>
      moveBottles(c, { batchId: "b1", cellarId: "lake", bottleIds: ["i"] }),
    FinishBottles: (c) => finishBottles(c, { batchId: "b1", bottleIds: ["i"] }),
    PutBackBottles: (c) =>
      putBackBottles(c, { batchId: "b1", bottleIds: ["i"] }),
    ConfirmDrafts: (c) =>
      confirmDrafts(c, {
        batchId: "b1",
        expectedDrinks: 1,
        expectedBottles: 2,
      }),
    ImportBottles: (c) =>
      importBottles(c, {
        batchId: "b1",
        cellarId: "lake",
        rows: [{ rowIndex: 0, quantity: 1 }],
      }),
    SetDrafts: (c) =>
      setDrafts(c, { batchId: "b1", draftIds: ["d"], cellarId: "lake" }),
    CheckInNewDrink: (c) =>
      checkInNewDrink(c, {
        batchId: "b1",
        checkInId: "c1",
        draftId: "d",
        log: {},
      }),
    SetBatchBottleCount: (c) => setBatchBottleCount(c, "b1", 6),
    StopBatch: (c) => stopBatch(c, "b1"),
    ResumeBatch: (c) => resumeBatch(c, "b1", true),
    UndoBatch: (c) => undoBatch(c, "b1"),
  };

  for (const [name, write] of Object.entries(WRITES)) {
    test(name, async () => {
      const good = clientOf(() => ({ answer: batch() }));
      const ok = await write(good.client);
      expect(good.sent[0]?.name).toBe(name);
      expect(ok.ok && ok.data.cellars).toMatchObject([
        { bottles: 3, cellar: { id: "lake", name: "Lake House" } },
      ]);
      const no = await write(
        clientOf(() => ({ answer: refusal("READY_CHANGED") })).client,
      );
      expect(no.ok ? null : [no.error.code, no.error.reason]).toEqual([
        "CONFLICT",
        "READY_CHANGED",
      ]);
      const away = await write(clientOf(() => ({}), { offline: true }).client);
      expect(away.ok ? null : away.error.code).toBe("TRANSPORT");
    });
  }
});

describe("what a settled batch drops from the cache", () => {
  test("every field named is in the schema", () => {
    const schema = buildSchema(
      readFileSync(
        fileURLToPath(
          new URL(
            "../../../../../packages/schema/schema.graphql",
            import.meta.url,
          ),
        ),
        "utf8",
      ),
    );
    const fieldsOf = (name: string) => {
      const type = schema.getType(name);
      return isObjectType(type) ? type.getFields() : {};
    };
    for (const { query, viewer, cellar = [], item = [] } of Object.values(
      LISTS_OF,
    ).flat()) {
      for (const name of cellar) {
        expect(fieldsOf("Cellar")).toHaveProperty(name);
      }
      for (const name of item) expect(fieldsOf("Tea")).toHaveProperty(name);
      for (const name of query) expect(fieldsOf("Query")).toHaveProperty(name);
      for (const name of viewer)
        expect(fieldsOf("Viewer")).toHaveProperty(name);
    }
  });

  /** Reads both lists, runs `act`, reads again: which went to the server? */
  const rereadAfter = async (
    c: ReturnType<typeof clientOf>,
    act: () => Promise<unknown>,
  ) => {
    const read = async () => {
      await c.client.query(AllBottlesCountsQuery, {});
      await c.client.query(ToFinishSummaryQuery, {});
    };
    await read();
    const before = [c.count("AllBottlesCounts"), c.count("ToFinishSummary")];
    await act();
    await read();
    return {
      bottles: c.count("AllBottlesCounts") - (before[0] ?? 0) > 0,
      drafts: c.count("ToFinishSummary") - (before[1] ?? 0) > 0,
    };
  };

  const EXPECTED: Record<
    BottleBatch["action"],
    { bottles: boolean; drafts: boolean }
  > = {
    ADD: { bottles: true, drafts: false },
    MOVE: { bottles: true, drafts: false },
    FINISH: { bottles: true, drafts: false },
    PUT_BACK: { bottles: true, drafts: false },
    CONFIRM_DRAFTS: { bottles: true, drafts: true },
    IMPORT: { bottles: true, drafts: true },
    SET_DRAFTS: { bottles: false, drafts: true },
    CHECK_IN_NEW: { bottles: false, drafts: true },
  };
  for (const [action, expected] of Object.entries(EXPECTED)) {
    test(`${action}: over in its own answer`, async () => {
      const c = clientOf(() => ({ answer: batch({ action }) }));
      expect(await rereadAfter(c, () => undoBatch(c.client, "b1"))).toEqual(
        expected,
      );
    });
  }

  test("a poll that finds it ended drops them once", async () => {
    let status = "RUNNING";
    const c = clientOf(() => ({ bottleBatch: batch({ status }) }));
    const poll = () =>
      c.client
        .query(
          BottleBatchQuery,
          { id: "b1" },
          { requestPolicy: "network-only" },
        )
        .toPromise();
    const none = { bottles: false, drafts: false };
    expect(await rereadAfter(c, poll)).toEqual(none);
    status = "COMPLETED";
    expect(await rereadAfter(c, poll)).toEqual({
      bottles: true,
      drafts: false,
    });
    expect(await rereadAfter(c, poll)).toEqual(none);
  });

  test("opening one that ended long ago, or a refusal, drops nothing", async () => {
    const none = { bottles: false, drafts: false };
    const old = clientOf(() => ({ bottleBatch: batch() }));
    expect(
      await rereadAfter(old, () =>
        old.client.query(BottleBatchQuery, { id: "b1" }).toPromise(),
      ),
    ).toEqual(none);
    const no = clientOf(() => ({ answer: refusal("BATCH_EXPIRED") }));
    expect(await rereadAfter(no, () => undoBatch(no.client, "b1"))).toEqual(
      none,
    );
  });

  test("a started batch is the last one at once", async () => {
    const c = clientOf(({ name }) =>
      name === "LastBatch"
        ? { me: { __typename: "Viewer", id: "me", lastBatch: null } }
        : { answer: batch({ status: "RUNNING" }) },
    );
    await c.client.query(LastBatchQuery, {});
    await moveBottles(c.client, {
      batchId: "b1",
      cellarId: "lake",
      bottleIds: ["i"],
    });
    await c.client.query(LastBatchQuery, {});
    expect(c.count("LastBatch")).toBe(2);
  });

  test("Not tonight asks for the picks again, and says how many are away", async () => {
    const c = clientOf(() => ({
      answer: { __typename: "TonightSkips", skipped: 2 },
    }));
    const vars = { timeZone: "Europe/Paris" };
    await c.client.query(DrinkTonightQuery, vars);
    const result = await skipTonight(
      c.client,
      { id: "w1", type: "WINE" },
      "Europe/Paris",
    );
    expect(result.ok && result.data.skipped).toBe(2);
    await c.client.query(DrinkTonightQuery, vars);
    expect(c.count("DrinkTonight")).toBe(2);
  });

  describe("what the cellars and drinks themselves hold (R-331)", () => {
    const Move = graphql(`
      mutation Move {
        updateCellarItem(cellarId: "home", cellarItemId: "b1", input: {}) {
          __typename
          ... on CellarItem {
            id
            cellarId
          }
        }
      }
    `);
    const Listed = graphql(`
      query Listed($itemId: ID!, $type: ItemType!) {
        item(id: $itemId, type: $type) {
          __typename
          ... on QueryItemSuccess {
            data {
              __typename
              id
              myBottles(first: 1) {
                totalCount
              }
            }
          }
        }
      }
    `);
    const KINDS = (n: number) => ({
      __typename: "ItemTypeCounts",
      ...COUNTS,
      total: n,
    });
    /** Reads both cellars' counts, runs `act`, reads them by another link. */
    const askedAgain = async (action: BottleBatch["action"]) => {
      const c = clientOf(({ name, variables }) =>
        name === "CellarOpenCounts" || name === "Again"
          ? {
              cellar: {
                __typename: "Cellar",
                id: variables.cellarId,
                name: "A cellar",
                itemCounts: KINDS(9),
                openCounts: KINDS(5),
              },
            }
          : name === "Drink"
            ? {
                item: {
                  __typename: "Wine",
                  id: "w1",
                  name: "Barolo",
                  myBottles: {
                    __typename: "CellarItemConnection",
                    totalCount: 3,
                  },
                  myBottleCounts: {
                    __typename: "MyBottleCountConnection",
                    edges: [],
                  },
                },
              }
            : { answer: batch({ action }) },
      );
      const Again = graphql(`
        query Again($cellarId: ID!) {
          cellar(id: $cellarId) {
            __typename
            ... on Cellar {
              id
              name
            }
          }
        }
      `);
      const Drink = graphql(`
        query Drink($id: ID!, $type: ItemType!) {
          item(id: $id, type: $type) {
            __typename
            ... on Wine {
              id
              name
              myBottles(first: 1) {
                totalCount
              }
            }
          }
        }
      `);
      const wine = { id: "w1", type: "WINE" } as const;
      for (const cellarId of ["lake", "home"]) {
        await c.client.query(CellarOpenCountsQuery, { cellarId });
      }
      await c.client.query(Drink, wine);
      await undoBatch(c.client, "b1");
      // Edit cellar puts the link back, with the entity as it is held.
      for (const cellarId of ["lake", "home"]) {
        await c.client.query(Again, { cellarId });
      }
      c.sent.length = 0;
      for (const cellarId of ["lake", "home"]) {
        await c.client.query(CellarOpenCountsQuery, { cellarId });
      }
      await c.client.query(Drink, wine);
      return c.sent.map(({ name, variables }) => variables.cellarId ?? name);
    };

    test("the cellars it names, and every drink", async () => {
      expect(await askedAgain("FINISH")).toEqual(["lake", "Drink"]);
    });
    test("a move doesn't say where from: every cellar", async () => {
      expect(await askedAgain("MOVE")).toEqual(["lake", "home", "Drink"]);
    });
    test("R-424: a bottle moved on its own counts the drink's bottles again", async () => {
      for (const [document, asked] of [
        [MyBottleCountsQuery, 2],
        [Listed, 1],
      ] as const) {
        const c = clientOf(({ name }) =>
          name === "Move"
            ? {
                updateCellarItem: {
                  __typename: "CellarItem",
                  id: "b1",
                  cellarId: "lake",
                },
              }
            : {
                item: {
                  __typename: "QueryItemSuccess",
                  data: {
                    __typename: "Wine",
                    id: "w1",
                    myBottleCounts: {
                      __typename: "MyBottleCountConnection",
                      edges: [],
                    },
                    myBottles: {
                      __typename: "CellarItemConnection",
                      totalCount: 60,
                    },
                  },
                },
              },
        );
        const wine = { itemId: "w1", type: "WINE" } as const;
        await c.client.query(document, wine);
        await c.client.mutation(Move, {});
        await c.client.query(document, wine);
        expect(c.sent.filter(({ name }) => name !== "Move")).toHaveLength(
          asked,
        );
      }
    });
    test("drafts alone touch neither", async () => {
      expect(await askedAgain("SET_DRAFTS")).toEqual([]);
    });
  });
});
