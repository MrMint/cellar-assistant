import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  bandStrip,
  bandStripFromCounts,
  canEditList,
  cardMeta,
  fromRatingsLine,
  hasFullStrip,
  kindNoun,
  privacyLine,
  rankFromBandCounts,
  rankOf,
  rankOnAppend,
  shortDate,
  topNames,
  whoSeesLine,
} from "./model";

describe("kindNoun", () => {
  test("counts in the list's own words", () => {
    assert.equal(kindNoun("place", 113), "113 places");
    assert.equal(kindNoun("place", 1), "1 place");
    assert.equal(kindNoun("tea", 4), "4 teas");
    assert.equal(kindNoun("sake", 2), "2 sake");
    assert.equal(kindNoun("coffee", 1), "1 coffee");
    assert.equal(kindNoun("beer", 0), "0 beers");
    assert.equal(kindNoun("other", 3), "3 entries");
  });
});

describe("bandStrip", () => {
  test("five bands best first, zero bands kept as stubs", () => {
    const strip = bandStrip([5, 5, 4, 2], 4);
    assert.deepEqual(
      strip.segments.map((s) => [s.band, s.count]),
      [
        [5, 2],
        [4, 1],
        [3, 0],
        [2, 1],
        [1, 0],
      ],
    );
    assert.equal(strip.unloaded, 0);
  });

  test("a list longer than the read never invents a band for the rest", () => {
    const strip = bandStrip(new Array(100).fill(5), 113);
    assert.equal(strip.segments[0]?.count, 100);
    assert.equal(strip.unloaded, 13);
  });

  test("Unrated entries (band 0) are not drawn", () => {
    const strip = bandStrip([0, 0, 3], 3);
    assert.equal(
      strip.segments.reduce((sum, s) => sum + s.count, 0),
      1,
    );
  });
});

describe("rankOf", () => {
  const entries = [
    { id: "a", band: 4, position: 0 },
    { id: "b", band: 5, position: 1 },
    { id: "c", band: 5, position: 0 },
  ];
  test("band desc, position asc", () => {
    assert.equal(rankOf(entries, "c"), 1);
    assert.equal(rankOf(entries, "b"), 2);
    assert.equal(rankOf(entries, "a"), 3);
    assert.equal(rankOf(entries, "zz"), null);
  });
});

describe("shortDate", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  test("this year: month and day; earlier: with the year", () => {
    assert.equal(shortDate("2026-09-13T10:00:00Z", now), "Sep 13");
    assert.equal(shortDate("2025-06-15T10:00:00Z", now), "Jun 15, 2025");
    assert.equal(shortDate(null, now), null);
  });
});

describe("fromRatingsLine", () => {
  test("past the cap names the best of the whole count", () => {
    assert.equal(fromRatingsLine("beer", 165), "Best 100 of 165 beers");
    assert.equal(fromRatingsLine("wine", 12), "Your 12 wines");
    assert.equal(fromRatingsLine("place", 1), "Your 1 place");
  });
  test("F-218: none rated says so", () => {
    assert.equal(fromRatingsLine("place", 0), "No places rated yet");
    assert.equal(fromRatingsLine("beer", 0), "No beers rated yet");
  });
});

describe("whoSeesLine (H-73)", () => {
  test("a public list also shows in Discover and on the profile", () => {
    assert.match(whoSeesLine("PUBLIC"), /Discover.*profile.*link/);
    assert.doesNotMatch(whoSeesLine("FRIENDS"), /Discover/);
    assert.equal(whoSeesLine("PRIVATE"), "Only you can see it");
  });
});

describe("privacyLine", () => {
  test("who can open the link, in the sheet's words", () => {
    assert.equal(privacyLine("PRIVATE"), "Only you can open the link");
    assert.equal(privacyLine("FRIENDS"), "Friends can open the link");
    assert.equal(privacyLine("PUBLIC"), "Anyone with the link can open it");
  });
});

describe("canEditList: only the list's maker writes to it", () => {
  test("a stranger, a signed-out viewer and an unknown owner never can", () => {
    assert.equal(canEditList("u1", "u1"), true);
    assert.equal(canEditList("u2", "u1"), false);
    assert.equal(canEditList(null, "u1"), false);
    assert.equal(canEditList(undefined, "u1"), false);
    assert.equal(canEditList("u1", null), false);
    assert.equal(canEditList("", ""), false);
  });
});

describe("rankOnAppend: where an add lands, from the bands at hand", () => {
  test("one past every entry in its band or above", () => {
    assert.equal(rankOnAppend([5, 5, 4, 2], 4, 5), 3);
    assert.equal(rankOnAppend([5, 5, 4, 2], 4, 4), 4);
    assert.equal(rankOnAppend([5, 5, 4, 2], 4, 1), 5);
    assert.equal(rankOnAppend([], 0, 3), 1);
  });
  test("unrated entries never count, and a partial read says nothing", () => {
    assert.equal(rankOnAppend([0, 0, 3], 3, 3), 2);
    assert.equal(rankOnAppend([5, 5], 113, 5), null);
    assert.equal(rankOnAppend([5], 1, 0), null);
  });
});

describe("F-181: bandCounts (F-85), exact past any page of entries", () => {
  // [0] Unrated … [5] the top band, adding up to itemCount.
  const counts = [7, 40, 30, 20, 60, 50];
  test("the card's band bar draws every entry, none left unloaded", () => {
    assert.deepEqual(bandStripFromCounts(counts), {
      segments: [
        { band: 5, count: 50 },
        { band: 4, count: 60 },
        { band: 3, count: 20 },
        { band: 2, count: 30 },
        { band: 1, count: 40 },
      ],
      unloaded: 0,
    });
  });
  test("a short or missing array draws empty bands, not a guess", () => {
    assert.deepEqual(
      bandStripFromCounts([]).segments.map((s) => s.count),
      [0, 0, 0, 0, 0],
    );
  });
  test("an add's #n, read after it landed: everything in its band or above", () => {
    // 200 entries: the 100-entry page would have said nothing.
    assert.equal(rankFromBandCounts(counts, 5), 50);
    assert.equal(rankFromBandCounts(counts, 4), 110);
    assert.equal(rankFromBandCounts(counts, 1), 200);
  });
  test("Unrated has no rank, and a band with nothing in it cannot hold the add", () => {
    assert.equal(rankFromBandCounts(counts, 0), null);
    assert.equal(rankFromBandCounts([0, 0, 0, 0, 0, 0], 3), null);
    assert.equal(rankFromBandCounts([], 3), null);
  });
});

describe("list card meta (LST-50, LST-51)", () => {
  test("privacy word, then the count in the list's noun", () => {
    assert.equal(cardMeta("FRIENDS", "place", 113), "Friends · 113 places");
    assert.equal(cardMeta("PUBLIC", "beer", 1), "Public · 1 beer");
  });
  test("an empty list reads Empty, never 0", () => {
    assert.equal(cardMeta("PRIVATE", "wine", 0), "Private · Empty");
  });
  test("an unknown privacy reads as the safest word", () => {
    assert.equal(cardMeta("WHATEVER", "wine", 2), "Private · 2 wines");
  });
  test("top three names, best first, blanks skipped", () => {
    assert.equal(topNames(["A", "", "B", "C", "D"]), "A · B · C");
    assert.equal(topNames([null, undefined]), null);
  });
});

describe("photo strip only with four photos (LST-49)", () => {
  test("four photos: a strip", () => {
    assert.equal(hasFullStrip(["a", "b", "c", "d"]), true);
  });
  test("one missing, or fewer than four: none", () => {
    assert.equal(hasFullStrip(["a", null, "c", "d"]), false);
    assert.equal(hasFullStrip(["a", "b", "c"]), false);
    assert.equal(hasFullStrip([]), false);
  });
});
