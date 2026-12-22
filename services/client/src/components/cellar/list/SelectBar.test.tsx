/**
 * The shelf's bulk writes (DSA-81, L30): a client loop over the selection,
 * one bottle at a time, with a partial-failure count and an Undo that sends
 * back only what moved. Every guard refuses before any call, so a refused
 * write sends nothing.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  bottleIdsOf,
  clearedNote,
  finishBottles,
  listPicks,
  moveBottles,
} from "./SelectBar";

type Sent = { cellarId: string; cellarItemId: string; input: unknown };

const okUpdate = (sent: Sent[], fail: ReadonlySet<string> = new Set()) =>
  (async (vars: Sent) => {
    sent.push(vars);
    if (fail.has(vars.cellarItemId)) {
      return {
        data: {
          updateCellarItem: {
            __typename: "NotFoundError",
            message: "Not found",
            code: "NOT_FOUND",
          },
        },
      };
    }
    return {
      data: {
        updateCellarItem: { __typename: "CellarItem", id: vars.cellarItemId },
      },
    };
  }) as unknown as Parameters<typeof moveBottles>[0];

const okEmpty = (sent: Sent[]) =>
  (async (vars: Sent) => {
    sent.push({ ...vars, input: "empty" });
    return {
      data: {
        emptyCellarItem: { __typename: "CellarItem", id: vars.cellarItemId },
      },
    };
  }) as unknown as Parameters<typeof finishBottles>[0]["empty"];

const tiles = [
  { key: "a1", name: "Demo A", bottleIds: ["a1", "a2"] },
  { key: "b1", name: "Demo B" },
];
const targets = [
  { id: "home", name: "Home" },
  { id: "basement", name: "Basement" },
];

describe("moveBottles", () => {
  test("moves every bottle of every tile, and Undo sends them back", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent), {
      cellarId: "home",
      canEdit: true,
      bottles: tiles,
      to: "basement",
      targets,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["home", "a1", { cellarId: "basement" }],
        ["home", "a2", { cellarId: "basement" }],
        ["home", "b1", { cellarId: "basement" }],
      ],
    );
    if (!result.ok) return;
    assert.equal(result.moved.length, 3);
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["basement", "a1", { cellarId: "home" }],
        ["basement", "a2", { cellarId: "home" }],
        ["basement", "b1", { cellarId: "home" }],
      ],
    );
  });

  test("a friend's shelf moves nothing", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent), {
      cellarId: "home",
      canEdit: false,
      bottles: tiles,
      to: "basement",
      targets,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("never into its own cellar, nor one that is not yours", async () => {
    const sent: Sent[] = [];
    for (const to of ["home", "someone-elses"]) {
      const result = await moveBottles(okUpdate(sent), {
        cellarId: "home",
        canEdit: true,
        bottles: tiles,
        to,
        targets,
      });
      assert.equal(result.ok, false, to);
    }
    assert.deepEqual(sent, []);
  });

  test("nothing selected sends nothing", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent), {
      cellarId: "home",
      canEdit: true,
      bottles: [],
      to: "basement",
      targets,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("CELLAR-5: more than 100 bottles go behind the one action, with one Undo", async () => {
    const sent: Sent[] = [];
    const ids = Array.from({ length: 177 }, (_, i) => `k${i}`);
    const many = [{ key: "k0", name: "Demo", bottleIds: ids }];
    const moved = await moveBottles(okUpdate(sent), {
      cellarId: "home",
      canEdit: true,
      bottles: many,
      to: "basement",
      targets,
    });
    assert.ok(moved.ok);
    assert.equal(moved.moved.length, 177);
    assert.equal((await moved.undo()).moved.length, 177);
    assert.equal(sent.length, 354);

    const finished = await finishBottles(
      { empty: okEmpty(sent), update: okUpdate(sent) },
      { cellarId: "home", canEdit: true, bottles: many },
    );
    assert.ok(finished.ok);
    assert.equal(finished.moved.length, 177);
  });

  test("CELLAR-4: Undo puts each bottle back in its place, in the same write", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent, new Set(["b1"])), {
      cellarId: "home",
      canEdit: true,
      bottles: [
        {
          key: "a1",
          name: "Demo A",
          bottleIds: ["a1", "a2"],
          bottles: [
            { id: "a1", location: "Attic" },
            { id: "a2", location: null },
          ],
        },
        {
          key: "b1",
          name: "Demo B",
          bottles: [{ id: "b1", location: "Rack 9" }],
        },
      ],
      to: "basement",
      targets,
    });
    assert.ok(result.ok);
    // b1 did not move, so its location is still where it was.
    assert.equal(result.unplaced, 1);
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["basement", "a1", { cellarId: "home", location: "Attic" }],
        ["basement", "a2", { cellarId: "home" }],
      ],
    );
  });

  test("V1-33: what a move says of the locations it cleared", () => {
    assert.equal(clearedNote(1, 0), null);
    assert.equal(
      clearedNote(1, 1),
      "Its location is cleared, Undo restores it",
    );
    assert.equal(
      clearedNote(3, 1),
      "One location is cleared, Undo restores it",
    );
    assert.equal(
      clearedNote(3, 2),
      "2 locations are cleared, Undo restores them",
    );
  });

  test("a partial failure counts it, and Undo moves back only what moved", async () => {
    const sent: Sent[] = [];
    const result = await moveBottles(okUpdate(sent, new Set(["a2"])), {
      cellarId: "home",
      canEdit: true,
      bottles: tiles,
      to: "basement",
      targets,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.moved, ["a1", "b1"]);
    assert.deepEqual(result.failed, ["a2"]);
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => s.cellarItemId),
      ["a1", "b1"],
    );
  });
});

describe("bottleIdsOf (F-210, V2-a-3)", () => {
  test("a ×2 tile counts 2: the Move head says what will move", () => {
    assert.deepEqual(bottleIdsOf(tiles), ["a1", "a2", "b1"]);
    assert.equal(bottleIdsOf([tiles[0] ?? tiles[1]]).length, 2);
  });
});

describe("the bar's counts (F-259, V3-fid-9)", () => {
  test("Select all and N selected count bottles, as the shelf's head does", async () => {
    mock.module("next/navigation", () => ({
      useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
      usePathname: () => "/cellars/c1/items",
      useSearchParams: () => new URLSearchParams(),
    }));
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Client, Provider } = await import("urql");
    const { SelectBar } = await import("./SelectBar");
    const client = new Client({ url: "http://test.invalid", exchanges: [] });
    // Two tiles, three bottles: the x2 tile is two.
    const html = renderToStaticMarkup(
      <Provider value={client}>
        <SelectBar
          cellarId="c1"
          canEdit
          picked={tiles}
          all={tiles}
          onSelectAll={() => {}}
          onClear={() => {}}
        />
      </Provider>,
    );
    assert.match(html, /Select all (<!-- -->)?3</);
    assert.match(html, /aria-label="3 selected"/);
  });
});

describe("finishBottles", () => {
  test("F-69: finishes every bottle of a ×N tile, as Move moves them all", async () => {
    const sent: Sent[] = [];
    const result = await finishBottles(
      { empty: okEmpty(sent), update: okUpdate(sent) },
      { cellarId: "home", canEdit: true, bottles: tiles },
    );
    assert.equal(result.ok, true);
    assert.deepEqual(
      sent.map((s) => [s.cellarItemId, s.input]),
      [
        ["a1", "empty"],
        ["a2", "empty"],
        ["b1", "empty"],
      ],
    );
  });

  test("F-67: Undo puts a sealed bottle back sealed, an open one open", async () => {
    const sent: Sent[] = [];
    const at = "2026-12-10T10:00:00.000Z";
    // The server stamps a sealed bottle's openAt with the same instant as its
    // emptyAt; an open bottle keeps the openAt it had.
    const opened: Record<string, string> = { a2: "2026-11-01T09:00:00.000Z" };
    const empty = (async (vars: Sent) => {
      sent.push({ ...vars, input: "empty" });
      return {
        data: {
          emptyCellarItem: {
            __typename: "CellarItem",
            id: vars.cellarItemId,
            emptyAt: at,
            openAt: opened[vars.cellarItemId] ?? at,
            // R-255: b1 stood at 0, so the server kept no level.
            levelBeforeEmpty: vars.cellarItemId === "b1" ? null : 60,
          },
        },
      };
    }) as unknown as Parameters<typeof finishBottles>[0]["empty"];
    const result = await finishBottles(
      { empty, update: okUpdate(sent) },
      { cellarId: "home", canEdit: true, bottles: tiles },
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => [s.cellarId, s.cellarItemId, s.input]),
      [
        ["home", "a1", { emptyAt: null, openAt: null }],
        ["home", "a2", { emptyAt: null }],
        ["home", "b1", { emptyAt: null, openAt: null, percentageRemaining: 0 }],
      ],
    );
  });

  test("R-8: an already finished bottle is not sent, counted or un-finished", async () => {
    const mixed = [
      {
        key: "a1",
        name: "Demo A",
        bottleIds: ["a1", "a2"],
        bottles: [
          { id: "a1", location: null, finished: false },
          { id: "a2", location: null, finished: true },
        ],
      },
    ];
    const sent: Sent[] = [];
    const deps = { empty: okEmpty(sent), update: okUpdate(sent) };
    const result = await finishBottles(deps, {
      cellarId: "home",
      canEdit: true,
      bottles: mixed,
    });
    if (!result.ok) return assert.fail("refused");
    assert.deepEqual(result.moved, ["a1"]);
    await result.undo();
    assert.deepEqual(
      sent.map((s) => s.cellarItemId),
      ["a1", "a1"],
    );

    sent.length = 0;
    const none = await finishBottles(deps, {
      cellarId: "home",
      canEdit: true,
      bottles: [
        {
          key: "a2",
          name: "Demo A",
          bottles: [{ id: "a2", location: null, finished: true }],
        },
      ],
    });
    assert.equal(none.ok, false);
    assert.equal(sent.length, 0);
  });

  test("Undo after a response without dates leaves openAt alone", async () => {
    const sent: Sent[] = [];
    const result = await finishBottles(
      { empty: okEmpty(sent), update: okUpdate(sent) },
      { cellarId: "home", canEdit: true, bottles: [{ key: "b1", name: "B" }] },
    );
    if (!result.ok) return assert.fail("refused");
    sent.length = 0;
    await result.undo();
    assert.deepEqual(
      sent.map((s) => s.input),
      [{ emptyAt: null }],
    );
  });

  test("a friend's shelf finishes nothing", async () => {
    const sent: Sent[] = [];
    const result = await finishBottles(
      { empty: okEmpty(sent), update: okUpdate(sent) },
      { cellarId: "home", canEdit: false, bottles: tiles },
    );
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });
});

describe("listPicks (F-71, bulk Add to a list)", () => {
  test("each rated item once, in its rating's band; unrated left out", () => {
    const plan = listPicks([
      { key: "a1", name: "A", itemId: "i1", type: "WINE", rating: 4.5 },
      { key: "a2", name: "A again", itemId: "i1", type: "WINE", rating: 4.5 },
      { key: "b1", name: "B", itemId: "i2", type: "WINE", rating: 2 },
      { key: "c1", name: "C", itemId: "i3", type: "WINE", rating: null },
    ]);
    assert.equal(plan.kind, "wine");
    assert.deepEqual(
      plan.picks.map((p) => [p.id, p.entityType]),
      [
        ["i1", "wine"],
        ["i2", "wine"],
      ],
    );
    assert.ok(
      plan.picks[0].band > plan.picks[1].band,
      "higher rating, higher band",
    );
    assert.equal(plan.unrated, 1);
  });

  test("a mixed selection has no kind and sends nothing", () => {
    const plan = listPicks([
      { key: "a1", name: "A", itemId: "i1", type: "WINE", rating: 4 },
      { key: "b1", name: "B", itemId: "i2", type: "BEER", rating: 4 },
    ]);
    assert.equal(plan.kind, null);
    assert.deepEqual(plan.picks, []);
  });
});
