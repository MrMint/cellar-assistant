/**
 * R-253 (VQ-5 from the map's card): Add to a list, opened from the quick look,
 * stays with its text while the card gives way to the desktop's column.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("../hooks/usePlaceRanks", () => ({
  usePlaceRanks: () => ({ ranks: new Map(), refetch: () => {} }),
}));
const answers: Record<string, unknown> = {
  PlaceCard: { placeCard: { __typename: "NotFoundError" }, place: null },
  GetTierListsForPlace: {
    place: {
      __typename: "Place",
      id: "b",
      myInteraction: null,
      tierListEntries: { edges: [] },
    },
  },
  MyListOptionsPage: {
    me: { id: "me" },
    myTierLists: {
      __typename: "TierListConnection",
      pageInfo: { hasNextPage: false, endCursor: null },
      edges: [],
    },
  },
};
const asked: { operationName: string; variables: Record<string, unknown> }[] =
  [];
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body));
  asked.push(body);
  return new Response(
    JSON.stringify({ data: answers[body.operationName] ?? {} }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { useMediaQuery, breakpointUp } = await import("@/hooks/useMediaQuery");
const { openLayers, resetLayers } =
  await import("@/components/app/overlays/layers");
const { PlaceQuickLook } = await import("./PlaceQuickLook");
type PlaceResult = import("../types").PlaceResult;

const width = (px: number) => {
  // happy-dom takes every query for unmatched until its first resize.
  window.dispatchEvent(new Event("resize"));
  (
    window as unknown as {
      happyDOM: { setViewport: (size: { width: number }) => void };
    }
  ).happyDOM.setViewport({ width: px });
};
const wait = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)));
const turn = async (px: number) => {
  await act(async () => width(px));
  await wait();
};
const fill = async (field: HTMLInputElement | null, text: string) => {
  assert.ok(field);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    )?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const place = (id: string) =>
  ({
    id,
    name: `Place ${id}`,
    location: { type: "Point", coordinates: [0, 0] },
  }) as PlaceResult;

/** As the map holds it: the card's place on a phone, no card from md up. */
let closed = 0;
let listOpen = false;
const onListOpenChange = (open: boolean) => {
  listOpen = open;
};
function MapPage() {
  const desktop = useMediaQuery(breakpointUp("md"));
  return (
    <PlaceQuickLook
      places={desktop ? [place("a"), place("b")] : [place("b")]}
      origin={null}
      index={0}
      open={!desktop}
      onOpenChange={() => {
        closed += 1;
      }}
      onIndexChange={() => {}}
      hrefFor={() => "/map"}
      onListOpenChange={onListOpenChange}
    />
  );
}
const press = async (name: RegExp) => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    name.test((b.getAttribute("aria-label") ?? b.textContent ?? "").trim()),
  );
  assert.ok(button, `${name}: ${document.body.textContent}`);
  await act(async () => button.click());
  await wait();
};
const field = () =>
  document.querySelector<HTMLInputElement>(
    '[role="dialog"] input:not([type="checkbox"], [type="radio"])',
  );
const card = () => document.querySelector('[data-slot="place-quick-card"]');

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  width(430);
  closed = 0;
  asked.length = 0;
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

describe("R-253: Add to a list from the map's card, turned", () => {
  test("the new list's name stays, for the place the sheet was opened for", async () => {
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [fetchExchange],
      preferGetMethod: false,
    });
    await act(async () =>
      root.render(
        <Provider value={client}>
          <MapPage />
        </Provider>,
      ),
    );
    await wait();
    await press(/^Add to a list$/);
    await press(/^New place list$/);
    await fill(field(), "Patios");
    for (const px of [932, 430]) {
      await turn(px);
      assert.equal(field()?.value, "Patios", `${px}`);
      assert.equal(card() === null, px === 932);
      // The card's layer stays under the sheet's.
      assert.equal(openLayers(), 2, `${px}`);
      assert.equal(listOpen, true, "XC-3");
    }
    assert.deepEqual(
      new Set(
        asked
          .filter((op) => op.operationName === "GetTierListsForPlace")
          .flatMap((op) => Object.values(op.variables))
          .filter((value) => value === "a" || value === "b"),
      ),
      new Set(["b"]),
    );
    // Back closes the sheet, not the card under it.
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    assert.equal(closed, 0);
  });
});
