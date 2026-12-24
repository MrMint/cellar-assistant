/** LB29: which typed drinks are asked about before a second one is made. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { CatalogCandidate } from "./catalog-match";
import { onlyOneNamed } from "./typed-match";

const held = (
  id: string,
  name: string,
  vintage?: string,
  type: ApiItemType = "WINE",
): CatalogCandidate =>
  ({
    source: "search",
    type,
    item: { itemId: id, name, vintage },
  }) as CatalogCandidate;
const typed = (name: string, vintage = "") => ({
  name,
  description: "",
  attributes: { vintage },
});
const pick = (
  values: ReturnType<typeof typed>,
  candidates: readonly CatalogCandidate[],
) => onlyOneNamed("WINE", values, candidates)?.item.itemId;

describe("onlyOneNamed", () => {
  test("the very name, case, accents and punctuation aside", () => {
    const all = [held("a", "Château Palmer"), held("b", "Palmer")];
    assert.equal(pick(typed("chateau palmer"), all), "a");
    assert.equal(pick(typed("Palm"), all), undefined);
    assert.equal(pick(typed(" "), all), undefined);
  });

  test("of that kind only", () => {
    assert.equal(
      pick(typed("Ridge"), [held("a", "Ridge", undefined, "BEER")]),
      undefined,
    );
  });

  test("several of the name: none, unless the typed year is one of them", () => {
    const all = [held("a", "Ridge", "2019"), held("b", "Ridge", "2020")];
    assert.equal(pick(typed("Ridge"), all), undefined);
    assert.equal(pick(typed("Ridge", "2020"), all), "b");
    assert.equal(pick(typed("Ridge", "2021"), all), undefined);
  });

  test("one of the name in another year is still asked about", () => {
    assert.equal(
      pick(typed("Ridge", "2021"), [held("a", "Ridge", "2019")]),
      "a",
    );
  });
});
