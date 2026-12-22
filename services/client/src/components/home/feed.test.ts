/**
 * The Activity feed's rows (J-7): eyebrow, name, verdict, where, and a
 * person's check-ins on one day folded into one row.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AUTHOR_CHIPS,
  activityChipsOf,
  activityHref,
  dayPaneHead,
  dayWord,
  FEED_RESET,
  type FeedNode,
  feedEntriesFromNodes,
  groupRows,
  HOME_FEED_ROWS,
  HOME_FEED_ROWS_DESKTOP,
  isDayRow,
  localDayWindow,
  rowLabel,
  singleRows,
  utcDay,
} from "./feed";

const VIEWER = "viewer";
const SAM = {
  __typename: "UserProfile",
  id: "sam",
  displayName: "Sam Lee",
  avatarUrl: null,
};
const ANA = {
  __typename: "UserProfile",
  id: "ana",
  displayName: "Ana",
  avatarUrl: null,
};

const at = (minutesAgo: number) =>
  new Date(
    Date.parse("2026-10-09T12:00:00.000Z") - minutesAgo * 60_000,
  ).toISOString();

let serial = 0;
const item = (name: string) => ({
  __typename: "Beer",
  id: `w-${name}`,
  type: "BEER",
  name,
  isWantToTry: false,
  images: { edges: [] },
});

const base = (user: typeof SAM, minutesAgo: number) => {
  serial += 1;
  return {
    __typename: "ActivityEntry",
    id: `e${serial}`,
    occurredAt: at(minutesAgo),
    rank: null,
    cellarItemId: null,
    user,
    item: null,
    place: null,
    review: null,
    tierListItem: null,
    cellar: null,
    checkIn: null,
  };
};

const added = (
  user: typeof SAM,
  minutesAgo: number,
  name: string,
  cellar = { id: "c1", name: "Weekend Wines" },
) =>
  ({
    ...base(user, minutesAgo),
    kind: "ADDED",
    cellarItemId: `b-${serial}`,
    item: item(name),
    cellar: { __typename: "Cellar", ...cellar },
  }) as unknown as FeedNode;

const reviewed = (
  user: typeof SAM,
  minutesAgo: number,
  name: string,
  score: number,
) =>
  ({
    ...base(user, minutesAgo),
    kind: "REVIEWED",
    item: item(name),
    review: { __typename: "ItemReview", id: `r-${serial}`, score, text: null },
  }) as unknown as FeedNode;

const drank = (
  user: typeof SAM,
  minutesAgo: number,
  name: string,
  extra: {
    score?: number | null;
    note?: string | null;
    companions?: (typeof SAM)[];
    companionIds?: string[];
    place?: string | null;
  } = {},
) =>
  ({
    ...base(user, minutesAgo),
    kind: "CHECKED_IN",
    item: item(name),
    checkIn: {
      __typename: "ItemCheckIn",
      id: `k-${serial}`,
      score: extra.score ?? null,
      note: extra.note ?? null,
      tags: [],
      companionIds: extra.companionIds ?? [],
      place:
        extra.place === undefined || extra.place === null
          ? null
          : {
              __typename: "Place",
              id: "p1",
              name: extra.place,
              displayName: null,
            },
      companions: {
        edges: (extra.companions ?? []).map((node) => ({ node })),
      },
      recipe: null,
    },
  }) as unknown as FeedNode;

/** ux-c L08: a Made-it log — a recipe, no item; `null` once deleted (L44). */
const made = (
  user: typeof SAM,
  minutesAgo: number,
  recipe: string | null,
  extra: { score?: number | null; companionIds?: string[] } = {},
) => {
  const node = drank(user, minutesAgo, "unused", extra) as unknown as {
    checkIn: Record<string, unknown>;
  };
  return {
    ...node,
    item: null,
    checkIn: {
      ...node.checkIn,
      recipe:
        recipe === null
          ? null
          : { __typename: "Recipe", id: `r-${recipe}`, name: recipe },
    },
  } as unknown as FeedNode;
};

const ranked = (
  user: typeof SAM,
  minutesAgo: number,
  name: string,
  rank: number,
  band = 5,
) =>
  ({
    ...base(user, minutesAgo),
    kind: "TIER_LISTED",
    rank,
    item: item(name),
    tierListItem: {
      __typename: "TierListItem",
      id: `t-${serial}`,
      band,
      tierListId: "l1",
      tierList: { __typename: "TierList", id: "l1", name: "Reds, ranked" },
    },
  }) as unknown as FeedNode;

const rows = (nodes: FeedNode[]) =>
  groupRows(feedEntriesFromNodes(nodes, VIEWER));

const DAY = 24 * 60;

describe("a row reads as the board's", () => {
  test("each kind: eyebrow of who and the verb, the name, verdict, where", () => {
    const [add, rate, had, rank] = rows([
      added(SAM, 1, "Barolo"),
      reviewed(ANA, 2, "Pliny", 4.5),
      drank(SAM, 3, "Lagavulin", { score: 4, place: "Old Mill" }),
      ranked(ANA, 4, "Barolo", 2, 4),
    ]);
    assert.equal(add?.eyebrow, "Sam Lee added");
    assert.equal(add?.title, "Barolo");
    assert.equal(add?.where, "Weekend Wines");
    assert.equal(add?.verdict, null);
    assert.equal(add?.href, "/beers/w-Barolo");
    assert.equal(add?.verb, "added");

    assert.equal(rate?.eyebrow, "Ana rated");
    assert.deepEqual(rate?.verdict, { kind: "stars", value: 4.5, own: false });
    assert.equal(rate?.verb, "rated");

    assert.equal(had?.eyebrow, "Sam Lee checked in");
    assert.equal(had?.where, "Old Mill");
    assert.deepEqual(had?.verdict, { kind: "stars", value: 4, own: false });
    assert.equal(had?.verb, "checked-in");

    assert.equal(rank?.eyebrow, "Ana ranked");
    assert.deepEqual(rank?.verdict, { kind: "rank", rank: 2, band: 4 });
    assert.equal(rank?.where, "Very good · Reds, ranked");
    assert.equal(rank?.verb, "ranked");
  });

  test("the viewer's own rows say You and keep gold stars, no bookmark", () => {
    const me = { ...SAM, id: VIEWER, displayName: "Riley" };
    const [mine] = rows([reviewed(me, 1, "Pliny", 4)]);
    assert.equal(mine?.eyebrow, "You rated");
    assert.equal(mine?.own, true);
    assert.deepEqual(mine?.verdict, { kind: "stars", value: 4, own: true });
    assert.equal(mine?.save, null);
  });

  test("a friend's single row keeps the bookmark", () => {
    const node = reviewed(SAM, 1, "Pliny", 4);
    const [row] = rows([node]);
    assert.notEqual(row?.save, null);
    assert.equal(row?.save?.saved, false);
  });

  test("the accessible name says verb, name, stars and day", () => {
    const [row] = rows([drank(SAM, 1, "Lagavulin", { score: 4 })]);
    assert.ok(row);
    assert.equal(
      rowLabel(row, "Today"),
      "Sam Lee checked in, Lagavulin, their stars 4, Today",
    );
  });
});

describe("Made it (ux-c L08)", () => {
  test("a friend's recipe log reads 'made', linking the recipe", () => {
    const [row] = rows([made(SAM, 1, "Negroni", { score: 4 })]);
    assert.equal(row?.eyebrow, "Sam Lee made");
    assert.equal(row?.title, "Negroni");
    assert.equal(row?.href, "/recipes/r-Negroni");
    assert.equal(row?.entries[0]?.itemType, "RECIPE");
  });

  test("L44: a log whose recipe was deleted says so, and links nowhere", () => {
    const [row] = rows([made(ANA, 1, null)]);
    assert.equal(row?.title, "a recipe that was deleted");
    assert.equal(row?.href, "");
  });
});

describe("a day's check-ins are one row (lead rulings 2026-12-06)", () => {
  test("one person's check-ins on one day fold into one row at the newest", () => {
    const [group, rate, ...rest] = rows([
      drank(SAM, 1, "Lagavulin", { place: "Old Mill" }),
      reviewed(ANA, 2, "Pliny", 4),
      drank(SAM, 3, "Barolo", { place: "Old Mill" }),
      drank(SAM, 4, "Lagavulin", { place: "Old Mill" }),
    ]);
    assert.equal(rest.length, 0);
    assert.equal(group?.eyebrow, "Sam Lee checked in 3");
    assert.equal(group?.title, "Lagavulin, Barolo");
    assert.equal(group?.where, "Old Mill");
    assert.equal(group?.verdict, null);
    assert.equal(group?.save, null, "which of them would it save?");
    assert.equal(rate?.eyebrow, "Ana rated");
  });

  test("two places leave the where off; another day or person is another row", () => {
    const [today, ana, yesterday] = rows([
      drank(SAM, 1, "A", { place: "Old Mill" }),
      drank(SAM, 2, "B", { place: "Corner Bar" }),
      drank(ANA, 3, "C"),
      drank(SAM, DAY, "D"),
    ]);
    assert.equal(today?.eyebrow, "Sam Lee checked in 2");
    assert.equal(today?.where, null);
    assert.equal(ana?.eyebrow, "Ana checked in");
    assert.equal(yesterday?.title, "D");
  });

  test("ratings and adds are never grouped", () => {
    const out = rows([
      added(SAM, 1, "A"),
      added(SAM, 2, "B"),
      reviewed(SAM, 3, "C", 4),
      reviewed(SAM, 4, "D", 3),
    ]);
    assert.equal(out.length, 4);
  });

  test("a list's rankings in one day are one row, naming the list and going to it (FRESH-25)", () => {
    const [list, single, ...rest] = rows([
      ranked(SAM, 5, "E", 1),
      ranked(SAM, 6, "F", 2),
      ranked(ANA, 7, "G", 1),
    ]);
    assert.equal(rest.length, 0);
    assert.equal(list?.eyebrow, "Sam Lee ranked 2");
    assert.equal(list?.title, "Reds, ranked");
    assert.equal(list?.href, "/tier-lists/l1");
    assert.equal(list?.where, null, "the title says the list already");
    assert.equal(list?.verdict, null);
    assert.equal(list?.save, null);
    assert.equal(list !== undefined && isDayRow(list), false);
    assert.equal(single?.eyebrow, "Ana ranked");
  });

  test("a day of check-ins and made drinks says checked in; all made says made (HOME-7)", () => {
    const [mixed] = rows([made(SAM, 1, "Negroni"), drank(SAM, 2, "A")]);
    assert.equal(mixed?.eyebrow, "Sam Lee checked in 2");
    const [all] = rows([made(SAM, 1, "Negroni"), made(SAM, 2, "Spritz")]);
    assert.equal(all?.eyebrow, "Sam Lee made 2");
  });

  test("a shared round counts in each person's day; alone it is one row naming both (HOME-6)", () => {
    const me = { ...SAM, id: VIEWER, displayName: "Riley" };
    const theirs = drank(SAM, 1, "A", { companionIds: [VIEWER] });
    const mine = drank(me, 1, "A", { companionIds: ["sam"] });
    const alone = rows([theirs, mine]);
    assert.deepEqual(
      alone.map((row) => row.eyebrow),
      ["You and Sam Lee checked in"],
    );
    // With more that day, each day says its own whole count.
    assert.deepEqual(
      rows([theirs, mine, drank(me, 2, "B")]).map((row) => row.eyebrow),
      ["Sam Lee checked in", "You checked in 2"],
    );
  });

  test("a day the next page may add to says no count until it is read (HOME-6, V3-15)", () => {
    const entries = feedEntriesFromNodes(
      [
        drank(SAM, 1, "A"),
        drank(SAM, 2, "B"),
        drank(SAM, DAY, "C"),
        drank(SAM, DAY + 1, "D"),
      ],
      VIEWER,
    );
    const eyebrows = (more: boolean) =>
      groupRows(entries, utcDay, more).map((row) => row.eyebrow);
    assert.deepEqual(eyebrows(true), [
      "Sam Lee checked in 2",
      "Sam Lee checked in",
    ]);
    assert.deepEqual(eyebrows(false), [
      "Sam Lee checked in 2",
      "Sam Lee checked in 2",
    ]);
  });

  test("one add of quantity 2 is one row: the same item that day (F-65, W-a-14)", () => {
    const [pair, other, ana, yesterday, ...rest] = rows([
      added(SAM, 1, "Barolo"),
      added(SAM, 2, "Barolo"),
      added(SAM, 3, "Pliny"),
      added(ANA, 5, "Barolo"),
      added(SAM, DAY, "Barolo"),
    ]);
    assert.equal(rest.length, 0);
    assert.equal(pair?.eyebrow, "Sam Lee added 2");
    assert.equal(pair?.title, "Barolo");
    assert.equal(pair?.where, "Weekend Wines");
    assert.equal(pair?.href, "/beers/w-Barolo", "the item, not a day view");
    assert.equal(pair?.entries.length, 1, "one thing: no day pane");
    assert.equal(pair?.sources.length, 2);
    assert.notEqual(pair?.save, null, "a friend's add keeps the bookmark");
    assert.deepEqual(
      [other?.title, ana?.eyebrow, yesterday?.eyebrow],
      ["Pliny", "Ana added", "Sam Lee added"],
    );
  });

  test("V1-24: a bottle moved since is no second row, and no one cellar is named", () => {
    const cabin = { id: "c2", name: "Cabin" };
    const [split, ...rest] = rows([
      added(SAM, 1, "Barolo", cabin),
      added(SAM, 2, "Barolo"),
    ]);
    assert.equal(rest.length, 0);
    assert.equal(split?.eyebrow, "Sam Lee added 2");
    assert.equal(split?.where, null);
    const [moved] = rows([
      added(SAM, 1, "Barolo", cabin),
      added(SAM, 2, "Barolo", cabin),
    ]);
    assert.equal(moved?.where, "Cabin");
  });

  test("V3-15: adds a page boundary may have cut say no number either", () => {
    const entries = feedEntriesFromNodes(
      [added(SAM, 1, "Barolo"), added(SAM, 2, "Barolo")],
      VIEWER,
    );
    assert.equal(groupRows(entries, utcDay, true)[0]?.eyebrow, "Sam Lee added");
    assert.equal(groupRows(entries)[0]?.eyebrow, "Sam Lee added 2");
  });

  test("a day a page boundary cut in two joins up when the next page lands", () => {
    const first = [drank(SAM, 1, "A"), reviewed(ANA, 2, "B", 4)];
    const second = [drank(SAM, 3, "C")];
    assert.equal(rows(first).length, 2);
    const joined = rows([...first, ...second]);
    assert.equal(joined.length, 2);
    assert.equal(joined[0]?.title, "A, C");
    assert.equal(joined[0]?.id, rows(first)[0]?.id, "the row keeps its key");
  });

  test("the day is keyed by the given zone: UTC before mount", () => {
    assert.equal(utcDay("2026-10-09T23:30:00.000Z"), "2026-10-09");
    const nodes = [drank(SAM, 1, "A"), drank(SAM, 2, "B")];
    const entries = feedEntriesFromNodes(nodes, VIEWER);
    assert.equal(groupRows(entries, (iso) => iso).length, 2);
    assert.equal(groupRows(entries).length, 1);
  });
});

describe("a grouped check-in row opens its day view (H5-29)", () => {
  test("the group goes to /activity for that person and day; a single one to its item", () => {
    const [group, single] = rows([
      drank(SAM, 1, "A"),
      drank(SAM, 2, "B"),
      drank(ANA, 3, "C"),
    ]);
    assert.equal(group?.href, "/activity?person=sam&day=2026-10-09");
    assert.notEqual(single?.href, "");
    assert.doesNotMatch(single?.href ?? "", /^\/activity/);
  });

  test("a local day key is padded for the link", () => {
    const entries = feedEntriesFromNodes(
      [drank(SAM, 1, "A"), drank(SAM, 2, "B")],
      VIEWER,
    );
    const [group] = groupRows(entries, () => "2026-3-7");
    assert.equal(group?.href, "/activity?person=sam&day=2026-03-07");
  });

  test("the day view never folds: one row per check-in, each to its item", () => {
    const entries = feedEntriesFromNodes(
      [drank(SAM, 1, "A"), drank(SAM, 2, "B")],
      VIEWER,
    );
    const out = singleRows(entries);
    assert.deepEqual(
      out.map((row) => [row.title, row.who]),
      [
        ["A", "Sam Lee"],
        ["B", "Sam Lee"],
      ],
    );
    assert.doesNotMatch(out[0]?.href ?? "", /^\/activity/);
  });

  test("localDayWindow: the browser's midnight to the next, or null for no such day", () => {
    const span = localDayWindow("2026-12-07");
    assert.ok(span !== null);
    assert.equal(
      new Date(span.from).getTime(),
      new Date(2026, 11, 7).getTime(),
    );
    assert.equal(
      new Date(span.until).getTime(),
      new Date(2026, 11, 8).getTime(),
    );
    for (const bad of ["2026-02-30", "2026-13-01", "yesterday", "2026-1-1"]) {
      assert.equal(localDayWindow(bad), null, bad);
    }
  });
});

describe("dayWord (KIT 3.4 dateAgo)", () => {
  const noon = new Date(2026, 9, 9, 12).getTime();
  const daysBack = (n: number) => new Date(2026, 9, 9 - n, 9).toISOString();
  test("Today, Yesterday, days ago, then the date", () => {
    assert.equal(dayWord(daysBack(0), noon), "Today");
    assert.equal(dayWord(daysBack(1), noon), "Yesterday");
    assert.equal(dayWord(daysBack(4), noon), "4 days ago");
    assert.match(dayWord(daysBack(20), noon), /Sep/);
  });
});

describe("Home's chips and length (L47, HOM-67)", () => {
  test("Home has All, You, Friends only and shows six rows", () => {
    assert.deepEqual([...AUTHOR_CHIPS], ["All", "You", "Friends"]);
    assert.equal(HOME_FEED_ROWS, 6);
  });
});

describe("a chip and back (W-10)", () => {
  test("a chip reset clears what is held and reads past the cache", () => {
    assert.deepEqual(FEED_RESET, { clear: true, fresh: true });
  });

  test("an event two pages both hold is one row", () => {
    const newest = added(SAM, 1, "Barolo");
    const older = reviewed(ANA, 400, "Pliny", 4);
    const entries = feedEntriesFromNodes([newest, older, newest], VIEWER);
    assert.equal(entries.length, 2);
    assert.equal(rows([newest, older, newest]).length, 2);
  });
});

describe("/activity's chips in its URL (H5-118)", () => {
  test("who and kind open the page narrowed; anything else is All", () => {
    assert.deepEqual(activityChipsOf({ who: "you", kind: "had" }), {
      author: "You",
      chip: "Had",
    });
    assert.deepEqual(activityChipsOf({ who: "Friends" }), {
      author: "Friends",
      chip: "All",
    });
    assert.deepEqual(activityChipsOf({ who: "nobody", kind: ["had"] }), {
      author: "All",
      chip: "All",
    });
  });

  test("the href round-trips, and is plain for All · All", () => {
    assert.equal(activityHref("All", "All"), "/activity");
    assert.equal(activityHref("You", "Had"), "/activity?who=you&kind=had");
    const query = new URLSearchParams(
      activityHref("Friends", "Ranked").split("?")[1],
    );
    assert.deepEqual(
      activityChipsOf({
        who: query.get("who") ?? undefined,
        kind: query.get("kind") ?? undefined,
      }),
      { author: "Friends", chip: "Ranked" },
    );
  });
});

describe("the day pane (Home-desktop `activity`, DSA-13)", () => {
  test("a grouped row is a day row; a single one is not", () => {
    const [group, single] = rows([
      drank(SAM, 1, "A", { place: "Old Mill" }),
      drank(SAM, 2, "B", { place: "Corner Bar" }),
      reviewed(ANA, 3, "C", 4),
    ]);
    assert.ok(group !== undefined && isDayRow(group));
    assert.ok(single !== undefined && !isDayRow(single));
  });

  test("its head: the day and who, the count, each place once", () => {
    const [group] = rows([
      drank(SAM, 1, "A", { place: "Old Mill" }),
      drank(SAM, 2, "B", { place: "Corner Bar" }),
      drank(SAM, 3, "C", { place: "Old Mill" }),
    ]);
    assert.ok(group !== undefined);
    assert.equal(group.sources.length, 3);
    const head = dayPaneHead(group, Date.parse("2026-10-09T12:00:00.000Z"));
    assert.equal(head.eyebrow, "Today · Sam Lee");
    assert.equal(head.title, "3 check-ins");
    assert.equal(head.places, "Old Mill · Corner Bar");
  });

  test("Home runs longer from md (home-more)", () => {
    assert.ok(HOME_FEED_ROWS_DESKTOP > HOME_FEED_ROWS);
    assert.equal(HOME_FEED_ROWS_DESKTOP, 13);
  });
});
