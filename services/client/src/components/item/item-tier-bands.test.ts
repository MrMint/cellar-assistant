/**
 * Also: "Your rank" (ITM-54) and "Everyone" (ITM-10) pick what they show.
 *
 * The "On Lists" band chips print the band word on the band's own fill: the
 * ink each fill carries must read at AA (4.5:1 — the chip is 12 px text).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  planBandChange,
  planRemove,
} from "@/components/map/places/place-entry-edit";
import { bandColor, color } from "@/lib/tokens";
import { everyoneSummary, whoRated } from "./ItemReviews";
import { BAND_CLASS, BAND_INK, rankEntryOf } from "./ItemTierLists";

function luminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
};

const INK_CLASS = { ink1: "text-ink-1", bg: "text-background" } as const;

describe("ItemTierLists band chips", () => {
  for (const band of [5, 4, 3, 2, 1] as const) {
    test(`band ${band}: its word reads on its fill`, () => {
      const ink = BAND_INK[band];
      const ratio = contrast(color[ink], bandColor[band]);
      assert.ok(
        ratio >= 4.5,
        `${ink} on band ${band} is ${ratio.toFixed(2)}:1`,
      );
      assert.match(BAND_CLASS[band] ?? "", new RegExp(INK_CLASS[ink]));
    });
  }
});

describe("Your rank reports one of your own lists (ITM-54, O-2, CC-3)", () => {
  const entries = [
    { id: "e-friend", band: 5, tier_list: { id: "l-friend", name: "Ana's" } },
    { id: "e-small", band: 4, tier_list: { id: "l-small", name: "Weeknight" } },
    { id: "e-big", band: 3, tier_list: { id: "l-big", name: "Every wine" } },
    { id: "e-hidden", band: 2, tier_list: null },
  ];
  const lists = [
    { id: "l-small", createdById: "me", itemCount: 12 },
    { id: "l-big", createdById: "me", itemCount: 113 },
    // A list the read returned whose maker is not the viewer: never "yours".
    { id: "l-friend", createdById: "ana", itemCount: 500 },
  ];

  test("your biggest list that ranks it, with its size", () => {
    const shown = rankEntryOf(entries, lists, "me");
    assert.equal(shown?.entry.id, "e-big");
    assert.equal(shown?.total, 113);
  });

  test("the list you came from leads when it is yours", () => {
    assert.equal(
      rankEntryOf(entries, lists, "me", "l-small")?.entry.id,
      "e-small",
    );
  });

  test("a friend's list is never offered, even as the list you came from", () => {
    assert.notEqual(
      rankEntryOf(entries, lists, "me", "l-friend")?.entry.id,
      "e-friend",
    );
    assert.equal(rankEntryOf(entries.slice(0, 1), lists, "me"), null);
  });

  test("nothing before the viewer is known", () => {
    assert.equal(rankEntryOf(entries, lists, null), null);
  });

  test("a band change plans no write for an entry that is not the shown one", () => {
    const shown = rankEntryOf(entries, lists, "me");
    assert.ok(shown);
    const rows = [
      { id: "e-big", band: 3 },
      { id: "e-friend", band: 5 },
    ];
    assert.equal(planBandChange([shown.entry], "e-friend", rows, 1), null);
    assert.equal(planRemove([shown.entry], "e-friend"), null);
    assert.equal(planRemove([shown.entry], "e-big")?.tierListId, "l-big");
  });
});

describe("Everyone (ITM-10, O-8)", () => {
  const who = (name: string) => ({
    user: { displayName: name, avatarUrl: "" },
  });

  test("one name, two names, then 'and N others'", () => {
    assert.equal(whoRated([who("Ana")], 1), "Ana");
    assert.equal(whoRated([who("Ana"), who("Ben")], 2), "Ana and Ben");
    assert.equal(whoRated([who("Ana"), who("Ben")], 3), "Ana and 2 others");
  });

  test("the page's summary first; a partial page never passes for everyone", () => {
    const given = { average: 4, count: 12 };
    assert.deepEqual(everyoneSummary([{ score: 2 }], given, false), given);
    assert.equal(everyoneSummary([{ score: 2 }], null, false), null);
    assert.deepEqual(
      everyoneSummary([{ score: 2 }, { score: 4 }], null, true),
      {
        average: 3,
        count: 2,
      },
    );
  });
});
