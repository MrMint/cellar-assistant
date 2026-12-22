/**
 * F-12 (WALK-B-6): on a phone, a place opened by a `?placeId=` deep link (or
 * just created, or a pin off the list) gets the same card as a list tap.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PlaceResult } from "../types";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(),
}));

mock.module("urql", () => ({
  useQuery: () => [{ fetching: false, data: undefined }, () => {}],
  useMutation: () => [{ fetching: false }, async () => ({})],
  createRequest: () => ({}),
  useClient: () => ({
    createRequestOperation: () => ({ key: 0 }),
    operations$: () => {},
    reexecuteOperation: () => {},
    query: () => {
      cardReads += 1;
      return { toPromise: async () => ({}) };
    },
  }),
}));
let cardReads = 0;
let rankReads = 0;
mock.module("../hooks/usePlaceRanks", () => ({
  usePlaceRanks: () => ({
    ranks: new Map(),
    refetch: () => {
      rankReads += 1;
    },
  }),
}));
let modal: { onUndone?: () => void } = {};
mock.module("../../tier-list/AddToTierListModal", () => ({
  AddToTierListModal: (props: typeof modal) => {
    modal = props;
    return null;
  },
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { PlaceQuickLook, quickLookFor } = await import("./PlaceQuickLook");

const place = (id: string) => ({ id, name: `Place ${id}` }) as PlaceResult;
const list = [place("a"), place("b"), place("c")];

describe("quickLookFor (F-12)", () => {
  test("a list tap shows the list's card at its row", () => {
    assert.deepEqual(quickLookFor(list, "b", null), { places: list, index: 1 });
  });
  test("a deep-linked place on the list opens the same card, with the list's pager", () => {
    assert.deepEqual(quickLookFor(list, null, place("c")), {
      places: list,
      index: 2,
    });
  });
  test("a deep-linked place off the list opens a card of its own", () => {
    const linked = place("z");
    assert.deepEqual(quickLookFor(list, null, linked), {
      places: [linked],
      index: 0,
    });
  });
  test("nothing peeked or selected: no card", () => {
    assert.equal(quickLookFor(list, null, null), null);
  });
});

test("H-71: undoing an add to a list reads the card, its rank and the map's again", async () => {
  let mapReads = 0;
  renderToStaticMarkup(
    <PlaceQuickLook
      places={[
        {
          ...place("a"),
          location: { type: "Point", coordinates: [0, 0] },
        } as PlaceResult,
      ]}
      origin={null}
      index={0}
      open
      onOpenChange={() => {}}
      onIndexChange={() => {}}
      hrefFor={() => "/map"}
      onRankChanged={() => {
        mapReads += 1;
      }}
    />,
  );
  modal.onUndone?.();
  await Promise.resolve();
  assert.deepEqual([cardReads, rankReads, mapReads], [1, 1, 1]);
});
