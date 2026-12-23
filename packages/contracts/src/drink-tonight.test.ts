import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  pickTonight,
  type TonightBottle,
  type TonightChoice,
  type TonightInput,
  tonightEndsAt,
} from "./drink-tonight.ts";
import type { ItemRef, ItemType } from "./items.ts";
import { addDays, type ShelfLifeEntry } from "./shelf-life.ts";

const NOW = new Date("2026-12-02T20:00:00Z");
const TODAY = "2026-12-02";
const day = (days: number): string => addDays(TODAY, days) ?? "";
const at = (days: number): string => `${day(days)}T20:00:00.000Z`;

let made = 0;
const bottle = (fields: Partial<TonightBottle> = {}): TonightBottle => {
  made += 1;
  const id = `b${String(made).padStart(4, "0")}`;
  return {
    id,
    cellarId: "home",
    item: { type: "WINE", id: `i-${id}` },
    itemName: id,
    style: { style: null },
    vintageYear: null,
    isOpen: fields.openAt != null,
    openAt: null,
    packagedOn: null,
    acquiredOn: null,
    drinkFrom: null,
    drinkUntil: null,
    createdAt: at(-10),
    rating: null,
    ...fields,
  };
};

const WHITE = {
  type: "WINE",
  match: { style: "WHITE" },
  label: "white wine",
} as const;
const TABLE: readonly ShelfLifeEntry[] = [
  { ...WHITE, basis: "opened", fromDays: 3, untilDays: 5 },
  { ...WHITE, basis: "acquired", fromMonths: 1, untilMonths: 3 },
  {
    type: "WINE",
    match: { style: "LONG" },
    label: "a keeper",
    basis: "opened",
    fromDays: 0,
    untilDays: 100,
  },
];

const pick = (
  bottles: readonly TonightBottle[],
  more: Partial<TonightInput> = {},
): TonightChoice[] =>
  pickTonight({
    bottles,
    skipped: [],
    now: NOW,
    timeZone: "UTC",
    first: 20,
    table: TABLE,
    ...more,
  });
const reasons = (...args: Parameters<typeof pick>) =>
  pick(...args).map((choice) => choice.reason);

/* -------------------------------------------------------------------------- */
/* The board's own rule, run on the board's own bottles                        */
/* -------------------------------------------------------------------------- */

type Fact = {
  item: string;
  name: string;
  ck: string;
  t: string;
  open: number | null;
  win: [number, number] | null;
  until: number | null;
  src: "user" | "typical" | null;
  label: string | null;
  stars: number | null;
  owned: number;
  date: string | null;
};
type BoardPick = Fact & { why: { group: "open" | "closing" | "stars" } };

/** `FACTS` and `candidates` as the board draws with them. */
const board = (() => {
  const html = readFileSync(
    new URL(
      "../../../docs/design/boards/areas/Drink-tonight.dc.html",
      import.meta.url,
    ),
    "utf8",
  );
  const script = html.slice(
    html.indexOf("const FACTS ="),
    html.indexOf("// one from each group in turn"),
  );
  return runInNewContext(`${script}; ({ FACTS, candidates })`) as {
    FACTS: Fact[];
    candidates: (facts: Fact[], skipped: string[]) => BoardPick[];
  };
})();

const refOf = (fact: Fact): ItemRef => ({
  type: fact.t.toUpperCase() as ItemType,
  id: fact.item,
});

/** Each fact as a bottle, and the shelf-life rows that give it its dates. */
const asBottles = (facts: readonly Fact[]) => {
  const table: ShelfLifeEntry[] = [];
  const bottles = facts.map((fact, n) => {
    const style = `s${n}`;
    const row = {
      type: refOf(fact).type,
      match: { style },
      label: fact.label ?? "",
    };
    if (fact.win !== null) {
      const [fromDays, untilDays] = fact.win;
      table.push({ ...row, basis: "opened", fromDays, untilDays });
    }
    if (fact.src === "typical") {
      table.push({
        ...row,
        basis: "packaged",
        fromMonths: -99,
        untilMonths: 0,
      });
    }
    const date = fact.until === null ? null : day(fact.until);
    return bottle({
      item: refOf(fact),
      itemName: fact.name,
      cellarId: fact.ck,
      style: { style },
      isOpen: fact.open !== null,
      openAt: fact.open === null ? null : at(-fact.open),
      packagedOn: fact.src === "typical" ? date : null,
      drinkUntil: fact.src === "typical" ? null : date,
      acquiredOn: day(-fact.owned),
      rating: fact.stars,
    });
  });
  return { bottles, table };
};

const REASON = { open: "OPEN", closing: "CLOSING", stars: "RATED" } as const;

describe("the board's rule on the board's bottles", () => {
  const places = [null, ...new Set(board.FACTS.map((fact) => fact.ck))];
  it.each(places)("picks what the board picks (cellar: %s)", (place) => {
    const facts = board.FACTS.filter((f) => place === null || f.ck === place);
    const { bottles, table } = asBottles(facts);
    const nameOf = new Map(bottles.map((b) => [b.id, b.itemName]));
    const drawn = board.candidates(facts, []);
    const picked = pick(bottles, { table, first: 1_000 });

    const names = (reason: string) =>
      picked
        .filter((choice) => choice.reason === reason)
        .map((choice) => nameOf.get(choice.bottleId));
    const boardNames = (group: BoardPick["why"]["group"]) =>
      drawn.filter((c) => c.why.group === group).map((c) => c.name);
    expect(names("OPEN")).toEqual(boardNames("open"));
    expect(names("CLOSING")).toEqual(boardNames("closing"));

    // LB4 overrules the board's order among the top rated, and only there.
    const rated = drawn.filter((c) => c.why.group === "stars");
    const tied = rated.filter((c) => c.stars === rated[0]?.stars).length;
    const mine = names("RATED");
    const theirs = boardNames("stars");
    expect(mine.slice(0, tied).sort()).toEqual(theirs.slice(0, tied).sort());
    expect(mine.slice(tied)).toEqual(theirs.slice(tied));

    for (const choice of picked) {
      const fact = drawn.find((c) => c.name === nameOf.get(choice.bottleId));
      if (fact === undefined) throw new Error("the board has no such pick");
      const open = fact.why.group === "open";
      const closing = fact.why.group === "closing";
      expect(choice).toMatchObject({
        reason: REASON[fact.why.group],
        cellarId: fact.ck,
        gotOn: day(-fact.owned),
        rating: fact.stars,
        openDays: open ? fact.open : null,
        openLifeFromDays: open ? fact.win?.[0] : null,
        openLifeUntilDays: open ? fact.win?.[1] : null,
        until: closing ? fact.date : null,
        untilSource: closing ? fact.src : null,
        typicalFor: closing && fact.src === "typical" ? fact.label : null,
      });
    }
  });

  it("counts what the note counts: 4 open, 31 closing, 39 top rated", () => {
    const { bottles, table } = asBottles(board.FACTS);
    const all = reasons(bottles, { table, first: 1_000 });
    expect(all).toHaveLength(74);
    expect(all.filter((reason) => reason === "OPEN")).toHaveLength(4);
    expect(all.filter((reason) => reason === "CLOSING")).toHaveLength(31);
    // `first` is of each reason (R2).
    expect(reasons(bottles, { table, first: 3 })).toEqual([
      ...Array(3).fill("OPEN"),
      ...Array(3).fill("CLOSING"),
      ...Array(3).fill("RATED"),
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* Its edges                                                                   */
/* -------------------------------------------------------------------------- */

describe("what is out", () => {
  it.each(["COFFEE", "TEA"] as const)("%s, however good", (type) => {
    const item = { type, id: type };
    expect(reasons([bottle({ item, rating: 5, drinkUntil: day(3) })])).toEqual(
      [],
    );
  });

  it("a sealed bottle past its date or before its window, whatever its rating", () => {
    const five = (more: Partial<TonightBottle>) =>
      reasons([bottle({ rating: 5, ...more })]);
    expect(five({ drinkUntil: day(-1) })).toEqual([]);
    expect(five({ drinkUntil: TODAY })).toEqual(["CLOSING"]);
    expect(five({ drinkFrom: day(1) })).toEqual([]);
    expect(five({ drinkFrom: TODAY })).toEqual(["RATED"]);
    // Bought ten days ago, and its kind wants a month.
    expect(five({ style: { style: "WHITE" }, acquiredOn: day(-10) })).toEqual(
      [],
    );
  });

  it("an open bottle past its kind's days, though its own date is far off", () => {
    const open = (days: number, more: Partial<TonightBottle> = {}) =>
      reasons([
        bottle({
          rating: 5,
          style: { style: "WHITE" },
          openAt: at(-days),
          ...more,
        }),
      ]);
    expect(open(6, { drinkUntil: day(500) })).toEqual([]);
    expect(open(5)).toEqual(["OPEN"]);
    // Too early to press, and still a fine glass.
    expect(open(2)).toEqual(["RATED"]);
    // Opened already, so its sealed dates no longer say anything.
    expect(open(3, { drinkFrom: day(9), drinkUntil: day(-9) })).toEqual([
      "OPEN",
    ]);
  });

  it("an open bottle whose days nobody knows, only by its own passed date", () => {
    const poured = { isOpen: true, rating: 4 };
    expect(reasons([bottle(poured)])).toEqual(["RATED"]);
    expect(reasons([bottle({ ...poured, drinkUntil: day(3) })])).toEqual([
      "RATED",
    ]);
    expect(reasons([bottle({ ...poured, drinkUntil: day(-1) })])).toEqual([]);
  });
});

describe("the edges of a reason", () => {
  it("OPEN with 14 days left, not 15", () => {
    const keeper = (openDays: number) =>
      reasons([bottle({ style: { style: "LONG" }, openAt: at(-openDays) })]);
    expect(keeper(86)).toEqual(["OPEN"]);
    expect(keeper(85)).toEqual([]);
  });

  it("CLOSING at 91 days, not 92; RATED at 4, not 3.5", () => {
    expect(reasons([bottle({ drinkUntil: day(91) })])).toEqual(["CLOSING"]);
    expect(reasons([bottle({ drinkUntil: day(92) })])).toEqual([]);
    expect(reasons([bottle({ rating: 4 })])).toEqual(["RATED"]);
    expect(reasons([bottle({ rating: 3.5 })])).toEqual([]);
  });
});

describe("one bottle a drink", () => {
  const item: ItemRef = { type: "WINE", id: "one" };
  it("an open one before a sealed one, and how many are in its cellar", () => {
    const picked = pick([
      bottle({ item, drinkUntil: day(2), rating: 5 }),
      bottle({ id: "open", item, isOpen: true, rating: 5 }),
      bottle({ item, drinkUntil: day(-2), rating: 5 }),
      bottle({ item, cellarId: "bar", rating: 5 }),
    ]);
    expect(picked).toHaveLength(1);
    expect(picked[0]).toMatchObject({
      bottleId: "open",
      reason: "RATED",
      sameHere: 3,
    });
  });

  it("the sealed one when the open one is past its best", () => {
    const style = { style: "WHITE" };
    const picked = pick([
      bottle({ item, style, openAt: at(-9), rating: 5 }),
      bottle({ id: "sealed", item, drinkUntil: day(2), rating: 5 }),
    ]);
    expect(picked.map((choice) => choice.bottleId)).toEqual(["sealed"]);
  });
});

/* -------------------------------------------------------------------------- */
/* Turns, skips and the clock                                                  */
/* -------------------------------------------------------------------------- */

const ids = (choices: readonly TonightChoice[]) =>
  choices.map((choice) => choice.bottleId);
const nightsOn = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

describe("the top rated take turns (LB4)", () => {
  const tied = ["c", "a", "b"].map((id) =>
    bottle({ id, item: { type: "WINE", id }, rating: 5 }),
  );
  const lower = [
    bottle({ id: "new", rating: 4.5, acquiredOn: day(-1) }),
    bottle({ id: "old", rating: 4.5, acquiredOn: day(-90) }),
  ];

  it("starts one further each day, and keeps the lower ones in order", () => {
    const week = Array.from({ length: 7 }, (_, n) =>
      ids(pick([...lower, ...tied], { now: nightsOn(n) })),
    );
    for (const [n, list] of week.entries()) {
      expect(list.slice(3)).toEqual(["old", "new"]);
      expect(list[0]).not.toBe(week[n + 1]?.[0]);
      expect(list.slice(0, 3).join("")).toMatch(/^(abc|bca|cab)$/);
    }
    expect(new Set(week.map(([one]) => one)).size).toBe(3);
  });

  it("a skip takes one out and leaves the others where they were", () => {
    const before = ids(pick(tied));
    for (const id of before) {
      expect(ids(pick(tied, { skipped: [{ type: "WINE", id }] }))).toEqual(
        before.filter((other) => other !== id),
      );
    }
    // Another kind's id is another drink.
    expect(ids(pick(tied, { skipped: [{ type: "BEER", id: "a" }] }))).toEqual(
      before,
    );
  });
});

describe("the day turns at 5 in the morning, where the person is", () => {
  const paris = "Europe/Paris";
  const closing = [bottle({ drinkUntil: "2026-12-02" })];

  it("4:59 is still last night, 5:00 is not", () => {
    const early = { now: new Date("2026-12-03T03:59:59Z"), timeZone: paris };
    const late = { now: new Date("2026-12-03T04:00:00Z"), timeZone: paris };
    expect(reasons(closing, early)).toEqual(["CLOSING"]);
    expect(reasons(closing, late)).toEqual([]);
    expect(tonightEndsAt(early.now, paris).toISOString()).toBe(
      "2026-12-03T04:00:00.000Z",
    );
    expect(tonightEndsAt(late.now, paris).toISOString()).toBe(
      "2026-12-04T04:00:00.000Z",
    );
  });

  it("counts the days a bottle is open in evenings", () => {
    const style = { style: "WHITE" };
    // Opened at 1 am on the 29th in Paris: the evening of the 28th.
    const [one] = pick([bottle({ style, openAt: "2026-11-29T00:00:00Z" })], {
      timeZone: paris,
    });
    expect(one?.openDays).toBe(4);
  });

  it.each([
    // Clocks go forward, back, and forward in the south.
    [paris, "2026-03-28T20:00:00Z", "2026-03-29T03:00:00.000Z"],
    [paris, "2026-10-24T20:00:00Z", "2026-10-25T04:00:00.000Z"],
    [paris, "2026-10-25T00:30:00Z", "2026-10-25T04:00:00.000Z"],
    ["America/Los_Angeles", "2026-03-08T04:00:00Z", "2026-03-08T12:00:00.000Z"],
    ["America/Los_Angeles", "2026-11-01T04:00:00Z", "2026-11-01T13:00:00.000Z"],
    ["Pacific/Auckland", "2026-09-26T10:00:00Z", "2026-09-26T16:00:00.000Z"],
    // UTC+13 on both sides of 5 am, UTC+14, UTC-11, and a half hour.
    ["Pacific/Tongatapu", "2026-12-02T15:59:59Z", "2026-12-02T16:00:00.000Z"],
    ["Pacific/Tongatapu", "2026-12-02T16:00:00Z", "2026-12-03T16:00:00.000Z"],
    ["Pacific/Kiritimati", "2026-12-02T20:00:00Z", "2026-12-03T15:00:00.000Z"],
    ["Pacific/Pago_Pago", "2026-12-02T20:00:00Z", "2026-12-03T16:00:00.000Z"],
    ["Asia/Kolkata", "2026-12-02T20:00:00Z", "2026-12-02T23:30:00.000Z"],
  ])("%s: a skip at %s ends at %s", (zone, from, until) => {
    expect(tonightEndsAt(new Date(from), zone).toISOString()).toBe(until);
  });

  it("reads a zone it does not know as UTC", () => {
    expect(tonightEndsAt(NOW, "Nowhere/Special").toISOString()).toBe(
      "2026-12-03T05:00:00.000Z",
    );
  });

  it("at UTC+13 it is tomorrow already", () => {
    // 6 am on the 3rd in Tonga, 5 pm on the 2nd in London.
    const now = new Date("2026-12-02T17:00:00Z");
    expect(reasons(closing, { now })).toEqual(["CLOSING"]);
    expect(reasons(closing, { now, timeZone: "Pacific/Tongatapu" })).toEqual(
      [],
    );
  });

  it("dates a bottle with no date of its own by the day it was added", () => {
    const added = bottle({ rating: 5, createdAt: "2026-11-30T23:30:00Z" });
    expect(pick([added], { timeZone: paris })[0]?.gotOn).toBe("2026-12-01");
  });
});
