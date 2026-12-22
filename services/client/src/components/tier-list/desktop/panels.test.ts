/**
 * MC-listpanels' arithmetic: facet counts from the rows passed in (L26),
 * Near me only with your point, "N of M", the compare rows, Swap them's
 * calls (never a call for an entry not on the board), and Add a place's
 * sections with the list's own entries taken out (L30).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NO_FILTER, toggleFacet } from "../adapter";
import type { AddEntryCandidate } from "../add-entry";
import type { TierListItemDisplay } from "../types";
import {
  addPlaceSections,
  compareFacts,
  filterGroups,
  filterTally,
  swapCalls,
  toggleNear,
} from "./panels";

const row = (
  id: string,
  band: number,
  kind: string,
  city: string,
  location: { latitude: number; longitude: number } | null = null,
): TierListItemDisplay => ({
  id,
  band,
  position: 0,
  name: `Place ${id}`,
  subtitle: "",
  href: `/places/p-${id}`,
  ownerScore: 4.5,
  viewerScore: null,
  publicRating: null,
  publicRatingCount: null,
  facets: {
    kind,
    city,
    state: "WI",
    style: null,
    country: null,
    maker: null,
  },
  location,
});

const HERE = { latitude: 43.07, longitude: -89.4 };
const ROWS = [
  row("1", 5, "Cocktail bar", "Madison", HERE),
  row("2", 5, "Cocktail bar", "Chicago"),
  row("3", 4, "Pub", "Madison", { latitude: 43.2, longitude: -89.4 }),
  row("4", 1, "Restaurant", "Chicago"),
];

describe("filterGroups", () => {
  test("counts each value over the whole list, not what other groups leave", () => {
    const filter = toggleFacet(NO_FILTER, "city", "Madison");
    const groups = filterGroups(ROWS, "place", filter, null);
    assert.deepEqual(
      groups.map((g) => g.key),
      ["near", "kind", "city", "state", "band"],
    );
    const kind = groups.find((g) => g.key === "kind");
    assert.deepEqual(
      kind?.chips.map((c) => [c.label, c.count, c.on]),
      [
        ["Cocktail bar", 2, false],
        ["Pub", 1, false],
        ["Restaurant", 1, false],
      ],
    );
    const city = groups.find((g) => g.key === "city");
    assert.deepEqual(
      city?.chips.map((c) => [c.label, c.on]),
      [
        ["Chicago", false],
        ["Madison", true],
      ],
    );
    const band = groups.find((g) => g.key === "band");
    assert.deepEqual(
      band?.chips.map((c) => [c.label, c.count]),
      [
        ["Outstanding", 2],
        ["Very good", 1],
        ["Good", 0],
        ["Mediocre", 0],
        ["Bad", 1],
      ],
    );
  });

  test("Near me is offered on a place list, counted once your point is known", () => {
    // F-266 (FR-22): the board draws the group before a location is known;
    // its chips then carry no count, as there is nothing to count from.
    const unknown = filterGroups(ROWS, "place", NO_FILTER, null)[0];
    assert.equal(unknown?.key, "near");
    assert.deepEqual(
      unknown?.chips.map((c) => [c.label, c.count]),
      [
        ["Within 2 km", undefined],
        ["Within 10 km", undefined],
      ],
    );
    assert.equal(
      filterGroups(ROWS, "wine", NO_FILTER, HERE).some((g) => g.key === "near"),
      false,
    );
    const near = filterGroups(ROWS, "place", NO_FILTER, HERE)[0];
    assert.equal(near?.key, "near");
    assert.deepEqual(
      near?.chips.map((c) => [c.label, c.count]),
      [
        ["Within 2 km", 1],
        ["Within 10 km", 1],
      ],
    );
    const on = toggleNear(NO_FILTER, 2000);
    assert.equal(on.near, 2000);
    assert.equal(toggleNear(on, 2000).near, null);
  });

  test("F-175: Near me draws the radii it is given, in the words given", () => {
    const near = filterGroups(ROWS, "place", NO_FILTER, HERE, (m) => `${m} m`, [
      2000,
    ] as never)[0];
    assert.deepEqual(
      near?.chips.map((c) => c.label),
      ["Within 2000 m"],
    );
  });

  test("Near me's radii read in the device's units (F-166, F-158)", () => {
    const miles = (metres: number) => `${(metres / 1609.344).toFixed(1)} mi`;
    const near = filterGroups(ROWS, "place", NO_FILTER, HERE, miles)[0];
    assert.deepEqual(
      near?.chips.map((c) => c.label),
      ["Within 1.2 mi", "Within 6.2 mi"],
    );
  });

  test("the tally is what the filter keeps, of the list", () => {
    assert.equal(filterTally(ROWS, NO_FILTER, null).label, "4 of 4");
    const bars = toggleFacet(NO_FILTER, "kind", "Cocktail bar");
    assert.equal(filterTally(ROWS, bars, null).label, "2 of 4");
    const none = toggleFacet(bars, "band", "1");
    assert.deepEqual(filterTally(ROWS, none, null), {
      kept: 0,
      total: 4,
      label: "0 of 4",
    });
  });
});

describe("compareFacts", () => {
  const NOW = new Date("2026-12-10T12:00:00Z");

  test("a row per fact the rows carry, – where one has none (F-104)", () => {
    const a = ROWS[0] as TierListItemDisplay;
    const b = { ...(ROWS[3] as TierListItemDisplay), ownerScore: null };
    assert.deepEqual(compareFacts(a, b, "place", NOW), [
      { label: "Band", a: "Outstanding", b: "Bad" },
      { label: "Kind", a: "Cocktail bar", b: "Restaurant" },
      { label: "Where", a: "Madison, WI", b: "Chicago, WI" },
      { label: "Rating", a: "4.5", b: "–" },
      { label: "Crowd", a: "–", b: "–" },
    ]);
  });

  test("Added, Your note and Also on when the rows carry them (F-103)", () => {
    const a = {
      ...(ROWS[0] as TierListItemDisplay),
      addedAt: "2026-09-13T10:00:00Z",
      notes: "Ask for the back bar",
      alsoOn: [{ listName: "Date night" }, { listName: "Madison" }],
    };
    const b = {
      ...(ROWS[3] as TierListItemDisplay),
      addedAt: "2025-06-15T10:00:00Z",
      notes: "  ",
      alsoOn: [],
    };
    assert.deepEqual(compareFacts(a, b, "place", NOW).slice(5), [
      { label: "Added", a: "Sep 13", b: "Jun 15, 2025" },
      { label: "Your note", a: "Ask for the back bar", b: "–" },
      { label: "Also on", a: "Date night, Madison", b: "–" },
    ]);
  });

  test("a fact neither row carries is left out, not drawn empty", () => {
    const a = { ...(ROWS[0] as TierListItemDisplay), addedAt: null };
    const b = ROWS[3] as TierListItemDisplay;
    assert.deepEqual(
      compareFacts(a, b, "place", NOW).map((fact) => fact.label),
      ["Band", "Kind", "Where", "Rating", "Crowd", "Added"],
    );
  });
});

describe("swapCalls", () => {
  const board = { 5: ["a", "b", "c"], 4: ["d"], 3: [], 2: [], 1: ["e"], 0: [] };

  test("two in one band trade places, each call moving one entry (RESILIENCE-21)", () => {
    assert.deepEqual(swapCalls(board, "a", "c"), [
      { band: 5, orderedIds: ["b", "c", "a"], movedId: "a" },
      { band: 5, orderedIds: ["c", "b", "a"], movedId: "c" },
    ]);
    assert.deepEqual(swapCalls(board, "c", "a"), [
      { band: 5, orderedIds: ["c", "a", "b"], movedId: "c" },
      { band: 5, orderedIds: ["c", "b", "a"], movedId: "a" },
    ]);
  });

  test("neighbours trade places in one call: one edit, one Undo", () => {
    assert.deepEqual(swapCalls(board, "b", "a"), [
      { band: 5, orderedIds: ["b", "a", "c"], movedId: "b" },
    ]);
  });

  test("across bands, each band gets the other's entry where it stood", () => {
    assert.deepEqual(swapCalls(board, "b", "e"), [
      { band: 1, orderedIds: ["b", "e"], movedId: "b" },
      { band: 5, orderedIds: ["a", "e", "c"], movedId: "e" },
    ]);
  });

  test("never a call for the same entry twice or one not on this board", () => {
    assert.equal(swapCalls(board, "a", "a"), null);
    assert.equal(swapCalls(board, "a", "someone-elses-row"), null);
    assert.equal(swapCalls(board, "ghost", "a"), null);
  });
});

describe("addPlaceSections", () => {
  const place = (id: string): AddEntryCandidate => ({
    id,
    entityType: "place",
    name: `Place ${id}`,
    subtitle: "",
    myScore: null,
  });

  test("takes out what is on the list, shows a repeat once and drops an empty section", () => {
    const onList = new Set(["/places/p1"]);
    const sections = addPlaceSections(
      [
        { title: "Visited, not ranked", candidates: [place("p1")] },
        {
          title: "Near you · not on this list",
          candidates: [place("p2"), place("p1"), place("p3")],
        },
        { title: "More", candidates: [place("p2")] },
      ],
      onList,
    );
    assert.deepEqual(
      sections.map((s) => [s.title, s.candidates.map((c) => c.id)]),
      [["Near you · not on this list", ["p2", "p3"]]],
    );
  });
});
