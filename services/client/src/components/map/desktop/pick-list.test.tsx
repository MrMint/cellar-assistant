/**
 * F-113 (H5C-mapb-1): the pick bar's Add to a list (Map-desktop
 * `plan-select`: "3 picked", Clear, Plan a route, Add to a list).
 */
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TierListPick } from "@/components/tier-list/actions";
import type { TierListOptionNode } from "@/components/tier-list/useAllMyTierLists";
import { MapDeskProvider } from "./map-desk";
import { PickBar } from "./PickBar";
import { addPicksToList, ownPlaceLists } from "./pick-list";

const node = (
  id: string,
  name: string,
  listType = "place",
  createdById = "me",
): TierListOptionNode => ({
  id,
  name,
  listType,
  createdById,
  itemCount: 0,
  bands: [],
});

describe("PickBar's Add to a list (F-113)", () => {
  it("offers Add to a list beside Plan a route", () => {
    const html = renderToStaticMarkup(
      <MapDeskProvider initial={{ picks: ["a", "b", "c"] }}>
        <PickBar />
      </MapDeskProvider>,
    );
    expect(html).toContain("3 picked");
    expect(html).toContain("Plan a route");
    expect(html).toContain("Add to a list");
  });

  it("lists only your own place lists, by name", () => {
    const lists = ownPlaceLists(
      [
        node("2", "Wine bars"),
        node("1", "Coffee"),
        node("3", "Reds", "wine"),
        node("4", "Theirs", "place", "them"),
      ],
      "me",
    );
    expect(lists).toEqual([
      { id: "1", name: "Coffee" },
      { id: "2", name: "Wine bars" },
    ]);
    expect(ownPlaceLists([node("1", "Coffee")], null)).toEqual([]);
  });

  it("puts the picks on the list unbanded, in pick order, and says so", async () => {
    const asked: { listId: string; picks: readonly TierListPick[] }[] = [];
    const outcome = await addPicksToList(
      ["b", "a"],
      { id: "l1", name: "Coffee" },
      async (listId, picks) => {
        asked.push({ listId, picks });
        return { success: true, added: 1, skipped: 1, editSeq: 7 };
      },
    );
    expect(asked).toEqual([
      {
        listId: "l1",
        picks: [
          { id: "b", entityType: "place", band: 0 },
          { id: "a", entityType: "place", band: 0 },
        ],
      },
    ]);
    expect(outcome).toEqual({
      ok: true,
      words: "Added 1 to Coffee · 1 already on it",
      undoSeq: 7,
    });
  });

  it("says when every pick was on it already, with nothing to undo", async () => {
    const outcome = await addPicksToList(
      ["a"],
      { id: "l1", name: "Coffee" },
      async () => ({ success: true, added: 0, skipped: 1, editSeq: null }),
    );
    expect(outcome).toEqual({
      ok: true,
      words: "Already on Coffee",
      undoSeq: null,
    });
  });

  it("passes a refusal on in its own words", async () => {
    const outcome = await addPicksToList(
      ["a"],
      { id: "l1", name: "Coffee" },
      async () => ({ success: false, error: "That list is full." }),
    );
    expect(outcome).toEqual({ ok: false, words: "That list is full." });
  });
});
